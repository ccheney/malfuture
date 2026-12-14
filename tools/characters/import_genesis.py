"""Convert the user's Genesis 9 Starter Essentials 1 of 3 ZIP into a local studio mesh.

Requires Python 3, NumPy and SciPy. Only data files are read, never Daz scripts.
No Daz geometry, source textures or processed character is part of the repository.
"""

import argparse
import gzip
import json
import os
import struct
import tempfile
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from scipy.spatial import cKDTree
import wardrobe

CACHE = Path.home() / ".cache" / "malfuture" / "genesis9.bin"
BASE = "Genesis 9/Base/"
ESSENTIALS = "Genesis 9 Starter Essentials/"
MORPH = "Morphs/Daz 3D/Base Feminine 9/BaseFeminine_"
SKIN = "edac8d"


def read_dsf(archive, path):
    name = "Content/data/Daz 3D/" + path + ".dsf"
    info = archive.getinfo(name)
    limit = 96 * 1024 * 1024
    if info.file_size > limit:
        raise ValueError(f"Unexpected DSF size: {path}")
    with archive.open(info) as stream:
        if stream.read(2) == b"\x1f\x8b":
            stream.seek(0)
            with gzip.GzipFile(fileobj=stream) as raw:
                data = raw.read(limit + 1)
        else:
            stream.seek(0)
            data = stream.read()
    if len(data) > limit:
        raise ValueError(f"Unexpected expanded DSF size: {path}")
    return json.loads(data)


def morph(archive, path, xyz):
    mod = read_dsf(archive, path)["modifier_library"][0]
    shape = mod["morph"]
    if shape["vertex_count"] != len(xyz):
        raise ValueError(f"Morph does not match {path}")
    changes = np.array(shape["deltas"]["values"])
    xyz[changes[:, 0].astype(int)] += changes[:, 1:]
    return mod["formulas"] if "formulas" in mod else []


def color(hex_value):
    return np.array(list(bytes.fromhex(hex_value)), dtype=float) / 255


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-10)


def triangles(geometry):
    indices, surfaces = [], []
    for _, material, *vertices in geometry["polylist"]["values"]:
        for i in range(1, len(vertices) - 1):
            indices.append([vertices[0], vertices[i], vertices[i + 1]])
            surfaces.append(material)
    return np.array(indices), np.array(surfaces)


def subdivide(xyz, faces):
    # One Catmull-Clark step on the all-quad Genesis cage. Keep the original
    # indices first, since other Daz files refer to the pre-subdivision cage.
    cells = np.array([f[2:] for f in faces])
    if cells.shape[1] != 4:
        raise ValueError("Expected a Genesis 9 quad cage")
    centers = xyz[cells].mean(axis=1)
    pairs = np.stack([cells, np.roll(cells, -1, axis=1)], axis=2).reshape(-1, 2)
    edges, ids, counts = np.unique(
        np.sort(pairs, axis=1), axis=0, return_inverse=True, return_counts=True
    )
    ids = ids.reshape(-1)
    mid = xyz[edges].mean(axis=1)
    edge_points = 2 * mid
    np.add.at(edge_points, ids, np.repeat(centers, 4, axis=0))
    edge_points /= 2 + counts[:, None]
    edge_points[counts == 1] = mid[counts == 1]
    n = np.maximum(1, np.bincount(cells.ravel(), minlength=len(xyz)))[:, None]
    accum = np.zeros_like(xyz)
    np.add.at(accum, pairs[:, 0], np.repeat(centers, 4, axis=0) + 2 * mid[ids])
    smooth = ((n - 3) * xyz + accum / n) / n
    smooth[n[:, 0] < 3] = xyz[n[:, 0] < 3]
    after = np.concatenate([smooth, centers, edge_points])
    first = cells.ravel()
    second = len(xyz) + len(cells) + ids
    third = len(xyz) + np.repeat(np.arange(len(cells)), 4)
    fourth = np.roll(second.reshape(-1, 4), 1, axis=1).ravel()
    tris = np.vstack(
        [
            np.stack([first, second, third], axis=1),
            np.stack([first, third, fourth], axis=1),
        ]
    )
    return after, tris


def normals(xyz, tris):
    a, b, c = xyz[tris].transpose(1, 0, 2)
    cross = np.cross(b - a, c - a)
    result = np.zeros_like(xyz)
    for col in tris.T:
        np.add.at(result, col, cross)
    return unit(result)


def mesh(xyz, tris, rgb, normal=None, weights=None):
    # Compact away all unreferenced vertices and emit the engine's 14 floats.
    used, inverse = np.unique(tris, return_inverse=True)
    v = np.zeros((len(used), 14), dtype="<f4")
    v[:, :3] = xyz[used]
    v[:, 3:6] = unit((normals(xyz, tris) if normal is None else normal)[used])
    if weights is not None:
        v[:, 6:8] = weights[used, :2]
    v[:, 8:11] = np.broadcast_to(rgb, xyz.shape)[used]
    if not np.isfinite(v).all() or len(v) == 0:
        raise ValueError("Invalid mesh")
    return v, inverse.flatten().astype("<u4")


def relaxed_pose(doc, xyz, pivots):
    # Lower each upper arm using the source joint weights, including its
    # descendants and twist joints. Apply the same transforms to the shirt.
    parent = {n["id"]: n.get("parent", "").split("#")[-1] for n in doc["node_library"]}
    joints = next(m["skin"]["joints"] for m in doc["modifier_library"] if "skin" in m)
    weights = np.zeros((len(xyz), 3))
    for side, sign in [("l", 1), ("r", -1)]:
        bone = side + "_upperarm"
        influence = np.zeros(len(xyz))
        for j in joints:
            name = j["id"]
            level = 0
            while name and name != bone:
                if name == side + "_hand":
                    level = 2
                if name == side + "_forearm":
                    level = max(level, 1)
                name = parent.get(name)
            if name and "node_weights" in j:
                for i, w in j["node_weights"]["values"]:
                    influence[i] += w
                    weights[i, : level + 1] += w
        theta = -sign * np.clip(influence, 0, 1) * 0.44
        c, s = np.cos(theta), np.sin(theta)
        ox, oy = pivots[bone][:2]
        x, y = xyz[:, 0] - ox, xyz[:, 1] - oy
        xyz[:, 0], xyz[:, 1] = ox + c * x - s * y, oy + s * x + c * y
    return np.clip(weights, 0, 1)


def skin_material(xyz):
    x, y, z = xyz.T
    rgb = np.tile(color(SKIN), (len(x), 1))
    # Paint the lips, cheek warmth and lid shadow in morphed head space (cm).
    u = np.abs(x)
    cheek = np.exp(-((u - 4.2) ** 2 / 4 + (y - 156) ** 2 / 2))
    rgb += (cheek * (z > 5))[:, None] * np.array([0.02, -0.085, -0.065])
    dy = y - 152.04 - 0.055 * u
    bow = 0.72 + 0.23 * np.exp(-(((u - 0.65) / 0.42) ** 2))
    lips = ((u / 2.52) ** 2 + (dy / bow) ** 2 < 1) & (z > 9.04 - u * 0.22)
    rgb[lips] = color("c5525b")
    rgb[lips & (dy < 0)] = color("ec7774")
    rgb[(u < 2.4) & (abs(dy) < 0.11) & (z > 8.8)] = color("652837")

    lid = ((u - 3.1) / 1.74) ** 2 + ((y - 159.2) / 0.71) ** 2
    rgb[(lid < 1) & (z > 7.2)] = color("a86062")
    return rgb


def fit(rest, shaped):
    # Eyebrows, lashes and strand roots follow the head morph without a
    # separate fitted morph. Blend neighboring deltas in rest space.
    ids = np.nonzero(rest[:, 1] > 144)[0]
    tree = cKDTree(rest[ids])
    delta = (shaped - rest)[ids]

    def project(points):
        dist, idx = tree.query(points, k=6)
        w = 1 / (dist**2 + 0.005)
        return (w[:, :, None] * delta[idx]).sum(axis=1) / w.sum(axis=1)[:, None]

    return project


def hair_mesh(g, project):
    # Daz supplies polylines, not renderable faces. Group a deterministic
    # subset into tapering two-sided ribbons, using a common scalp normal.
    v = np.array(g["vertices"]["values"], dtype=float)
    lines = g["polyline_list"]["values"][::11]
    offsets = project(v[[line[2] for line in lines]])
    strips, faces, colors, norms = [], [], [], []
    start = 0
    palette = [
        color(t) for t in ("114857", "196577", "236f7c", "338ea0", "215567", "278798")
    ]
    for j, (line, delta) in enumerate(zip(lines, offsets)):
        p = v[line[2:]] + delta
        if len(p) < 3:
            continue
        outward = unit((p - [0, 161, -1]) * [1, 0.84, 0.81])
        tangent = unit(np.gradient(p, axis=0))
        width = 0.29 * (1 - np.linspace(0, 1, len(p)) ** 2) + 0.008
        cross = unit(np.cross(tangent, outward)) * width[:, None]
        strips.append(np.stack([p - cross, p + cross], axis=1).reshape(-1, 3))
        norms.append(np.repeat(outward, 2, axis=0))
        colors.append(np.tile(palette[j % len(palette)], (len(p) * 2, 1)))
        a = np.arange(start, start + 2 * len(p) - 2, 2)
        tri = np.stack([a, a + 1, a + 2, a + 2, a + 1, a + 3], axis=1).reshape(-1, 3)
        faces.extend([tri, tri[:, ::-1]])
        start += len(p) * 2
    return mesh(
        np.vstack(strips), np.vstack(faces), np.vstack(colors), np.vstack(norms)
    )


def convert(archive):
    def part(path):
        d = read_dsf(archive, path)
        g = d["geometry_library"][0]
        return d, g, np.array(g["vertices"]["values"], dtype=float)

    doc, geo, body = part(BASE + "Genesis9")
    rest = body.copy()
    pivots = {
        n["id"]: np.array([c["value"] for c in n["center_point"]], dtype=float)
        for n in doc["node_library"]
    }
    for shape in ["Body", "Head"]:
        for op in morph(archive, BASE + MORPH + shape.lower() + "_bs_" + shape, body):
            bone, _, channel = op["output"].split("#")[-1].partition("?center_point/")
            if bone in pivots and channel in ("x", "y", "z"):
                pivots[bone]["xyz".index(channel)] += op["operations"][1]["val"]
    project = fit(rest, body)
    weights = relaxed_pose(doc, body, pivots)
    cells = geo["polylist"]["values"]
    sub, tris = subdivide(np.column_stack((body, weights)), cells)
    vertices, subweights = sub[:, :3], sub[:, 3:]
    # Remove the trunk under the opaque outfit. Preserve the neck, shoulders,
    # upper arms and legs, including all their boundary vertices.
    x, y, _ = vertices[tris].mean(axis=1).T
    covered = (y > 85) & (y < 136) & (abs(x) < np.where(y < 100, 15.5, 14.5))
    # The shoulders and upper sleeves are always under the fitted shirt,
    # including when the performer points and the sleeve rotates.
    covered |= (abs(x) > 10) & (y > 128) & (y < 141)
    skin = skin_material(vertices)
    # Use the authored material boundary, not a spatial mask through the chin.
    cavity = geo["polygon_material_groups"]["values"].index("Mouth Cavity")
    inside = np.array([f[1] == cavity for f in geo["polylist"]["values"]])
    skin[tris[np.tile(np.repeat(inside, 4), 2)]] = color("572337")
    skin_normals = normals(vertices, tris)
    tris_head = tris[y > 149]
    yield mesh(vertices, tris[~covered], skin, skin_normals, subweights)
    # A separate dressed, posed look uses the same base and a slight smile.
    original = body.copy()
    for side in ["Left", "Right"]:
        mod = read_dsf(archive, BASE + "Morphs/Daz 3D/FACS/facs_bs_MouthSmile" + side)[
            "modifier_library"
        ][0]
        data = np.array(mod["morph"]["deltas"]["values"])
        original[data[:, 0].astype(int)] += data[:, 1:] * 0.56
    posed, _ = subdivide(original, cells)
    torso = subweights[:, 0] < 0.5
    height = posed[:, 1]
    fabric = torso & (
        (height < 96 + abs(posed[:, 0]) * 0.34)
        | ((height > 114 - 0.16 * abs(posed[:, 0])) & (height < 132.6))
    )
    posed[fabric] += skin_normals[fabric] * 0.34
    portrait = list(
        wardrobe.sol_outfit(
            mesh,
            np.column_stack((posed, subweights[:, 0])),
            tris,
            normals(posed, tris),
            skin,
            color,
        )
    )
    # Fully lined skirt and crop top. Omit the covered surfaces and feet.
    shaped = wardrobe.face(vertices)
    hidden = (
        (abs(x) < np.where(y < 102, 22, 14.5))
        & (((y > 80) & (y < 97)) | ((y > 114) & (y < 134)))
    ) | (y < 32)
    mara = [
        mesh(
            shaped,
            tris[~hidden],
            wardrobe.portrait_color(vertices, skin),
            wardrobe.portrait_normals(shaped, normals(shaped, tris)),
        )
    ]
    # June's loose sweater, boots and hair are authored in the viewer.
    june_shape = wardrobe.face(vertices, june=True)
    exposed = (
        ((y > 139) & (abs(x) < 9.5))
        | ((y > 25) & (y < 86))
        | ((abs(x) > 24) & (y < 94))
    )
    june_skin = wardrobe.portrait_color(vertices, skin)
    june_skin *= np.array([0.98, 1.0, 0.91])
    june_shape[:, 0] += (
        np.sign(vertices[:, 0])
        * subweights[:, 0]
        * 5.35
        * wardrobe.smooth(0, 44, 135 - vertices[:, 1])
    )
    # Turn the palms slightly inward around the wrist and spread the fingers
    # in projection. Keep forearm and cuff contact unchanged.
    hand = subweights[:, 0] * wardrobe.smooth(0, 9, 91 - vertices[:, 1])
    angle = hand * 0.62
    side = np.sign(june_shape[:, 0])
    dx, dz = abs(june_shape[:, 0]) - 38.1, june_shape[:, 2] - 3.45
    june_shape[:, 0] = side * (
        38.1 + dx * np.cos(angle) - dz * np.sin(angle) - hand * 1.14
    )
    june_shape[:, 2] = 3.45 + dz * np.cos(angle) + dx * np.sin(angle)
    june = [
        mesh(
            june_shape,
            tris[exposed],
            june_skin,
            wardrobe.portrait_normals(june_shape, normals(june_shape, tris)),
        )
    ]
    for directory, file, colors in [
        ("G9 Base Shirt", "G9BaseShirt", ["194452", "172132", "26cbcf", "192333"]),
        ("G9 Base Shorts", "EssentialShortsG9", ["df8744", "31283e", "191a28"]),
    ]:
        root = ESSENTIALS + directory + "/"
        doc, geo, xyz = part(root + file)
        morph(archive, root + "Morphs/Daz 3D/Base/BaseFeminine_body_bs_Body", xyz)
        fit_weights = None
        if file == "G9BaseShirt":
            fit_weights = relaxed_pose(doc, xyz, pivots)
            # Ease the hem over the shorts. Daz normally does this with a
            # collision modifier at render time.
            amount = np.clip((101 - xyz[:, 1]) / 9, 0, 1)
            xyz[:, 0] *= 1 + 0.075 * amount
            xyz[:, 2] = (xyz[:, 2] + 2) * (1 + 0.095 * amount) - 2
        tris, surfaces = triangles(geo)
        normals_all = normals(xyz, tris)
        if file == "G9BaseShirt":
            mara.extend(wardrobe.knotted_tee(mesh, xyz, tris, normals_all, color))
        else:
            june.append(mesh(xyz, tris, color("39312b"), normals_all))
            mara.append(
                mesh(
                    xyz,
                    tris[xyz[tris, 1].mean(axis=1) < 96],
                    color("30202a"),
                    normals_all,
                )
            )
        for i, tint in enumerate(colors):
            if np.any(surfaces == i):
                yield mesh(
                    xyz, tris[surfaces == i], color(tint), normals_all, fit_weights
                )

    eye_doc, geo, xyz = part("Genesis 9/Genesis 9 Eyes/Genesis9Eyes")

    # Subdivide the eye surface before painting concentric iris details.
    xyz, tris = subdivide(
        xyz,
        [
            f
            for f in geo["polylist"]["values"]
            if "Moisture" not in geo["polygon_material_groups"]["values"][f[1]]
        ],
    )
    eyes = np.tile(color("dfd6cd"), (len(xyz), 1))
    eye_origins = {
        node["id"]: np.array([a["value"] for a in node["center_point"]])
        for node in eye_doc["node_library"]
    }
    for side, sign in [("l", 1), ("r", -1)]:
        pivot = pivots[side + "_eye"]
        ids = xyz[:, 0] * sign > 0
        xyz[ids] += pivot - eye_origins[side + "_eye"]
        dx, dy, dz = (xyz - pivot).T
        radius = np.hypot(dx, dy)
        for r, tint in [
            (0.65, "201c2b"),
            (0.54, "126275"),
            (0.44, "209d96"),
            (0.33, "151225"),
        ]:
            eyes[(radius < r) & (dz > 0)] = color(tint)
        eyes[(np.hypot(dx + 0.18, dy - 0.22) < 0.095) & (dz > 0)] = color("ffffff")
    yield mesh(xyz, tris, eyes)
    iris = np.min(
        [np.linalg.norm((xyz - pivots[s + "_eye"])[:, :2], axis=1) for s in ["l", "r"]],
        axis=0,
    )
    green = eyes.copy()
    green[(iris < 0.55) & (iris > 0.29)] = color("26ac87")
    mara.append(mesh(wardrobe.face(xyz), tris, green))
    amber = eyes.copy()
    amber[(iris < 0.57) & (iris > 0.28)] = color("97431b")
    amber[(iris < 0.47) & (iris > 0.28) & (xyz[:, 1] < 158.44)] = color("dc8a38")
    june.append(mesh(wardrobe.face(xyz, june=True), tris, amber))
    eyes[(iris < 0.55) & (iris > 0.30)] = color("e27242")
    portrait.append(mesh(xyz, tris, eyes))

    for file, tint in [
        ("Genesis 9/Genesis 9 Eyelashes/Genesis9Eyelashes", "251528"),
        (ESSENTIALS + "G9 Eyebrows Card Style 01/G9Eyebrows_CS01_8092", "203444"),
    ]:
        _, geo, xyz = part(file)
        xyz += project(xyz)
        tris, surfaces = triangles(geo)
        # The original cards depend on transparent strand textures. Taper
        # and flatten them into narrow, solid strokes for the ink pass.
        u = np.abs(xyz[:, 0])
        if "Eyelashes" in file:
            tris = tris[surfaces == 1]
            seam = np.interp(
                u,
                [1.4, 2, 3, 3.7, 4.55, 5.2],
                [158.37, 158.7, 159.04, 159, 158.76, 159.1],
            )
            xyz[:, 1] = seam + (xyz[:, 1] - seam) * 0.5
        else:
            ridge = np.interp(
                u, [0.9, 1.8, 3, 4.1, 5.75], [160, 160.22, 160.52, 160.69, 159.85]
            )
            xyz[:, 1] = ridge + (xyz[:, 1] - ridge) * 0.44
        yield mesh(xyz, tris, color(tint))
        portrait.append(mesh(xyz, tris, color("532634")))
        june.append(
            mesh(
                wardrobe.face(xyz, june=True),
                tris,
                color("180f13" if "Eyelashes" in file else "402219"),
            )
        )
        mara.append(
            mesh(
                wardrobe.face(xyz),
                tris,
                color("311420" if "Eyelashes" in file else "893424"),
            )
        )
    _, geo, _ = part(ESSENTIALS + "G9 Base dForce Pixie Hair/dForce Pixie Cut_708408")
    # The dynamic hair asset only contains strands. Use the actual root
    # distribution to fill in the scalp between them, following the skin.
    roots = np.array(geo["vertices"]["values"])[
        [strand[2] for strand in geo["polyline_list"]["values"]]
    ]
    tree = cKDTree(roots + project(roots))
    head = tris_head
    near = tree.query(vertices[head].mean(axis=1))[0] < 1.04
    yield mesh(
        vertices + 0.06 * skin_normals, head[near], color("164c5b"), skin_normals
    )
    yield hair_mesh(geo, project)
    yield combine(portrait)
    yield combine(mara)
    yield combine(june)


def combine(parts):
    vertices, indices = [], []
    count = 0
    for v, idx in parts:
        vertices.append(v)
        indices.append(idx + count)
        count += len(v)
    v = np.vstack(vertices)
    i = np.concatenate(indices).astype("<u4")
    if count > 1_000_000 or len(i) > 6_000_000 or i.max() >= count:
        raise ValueError("Mesh exceeds the limits of the local viewer")
    return v, i


def write_preview(path, parts):
    *base, hair, portrait, mara, june = parts
    body = combine(base)
    v, i = combine([body, hair, portrait, mara, june])
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
        tmp = Path(out.name)
        out.write(
            struct.pack(
                "<4sIIIIIIIIIII",
                b"G9MF",
                5,
                len(v),
                len(i),
                len(body[0]),
                len(body[1]),
                len(hair[0]),
                len(hair[1]),
                len(portrait[0]),
                len(portrait[1]),
                len(mara[0]),
                len(mara[1]),
            )
        )
        out.write(v.tobytes())
        out.write(i.tobytes())
    os.replace(tmp, path)
    print(f"Genesis 9 Feminine: {len(v):,} vertices, {len(i) // 3:,} triangles, {path}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "archive",
        nargs="?",
        type=Path,
        default=Path.home()
        / "Downloads/IM00086958-01_Genesis9StarterEssentials1Of3.zip",
    )
    args = parser.parse_args()
    with ZipFile(args.archive) as archive:
        write_preview(CACHE, convert(archive))
