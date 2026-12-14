"""Local studio variants. All measurements are in Genesis centimetres."""

import numpy as np


def smooth(low, high, x):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def partition(vertices, triangles, distance):
    """Cut triangles on a seam, interpolating attributes at the crossing.

    Both sides share positions but have independent material colours. This
    keeps hems crisp even when a diagonal seam cuts across a coarse quad.
    """
    inside = distance[triangles] >= 0
    count = inside.sum(axis=1)
    groups = [[triangles[count == 0]], [triangles[count == 3]]]
    additions = [vertices]
    offset = len(vertices)
    for n in (1, 2):
        mask = count == n
        if not mask.any():
            continue
        # Cycle the lone corner to the front, preserving winding.
        k = np.argmax(inside[mask] == (n == 1), axis=1)
        a, b, c = triangles[mask][
            np.arange(len(k))[:, None], (k[:, None] + np.arange(3)) % 3
        ].T
        new = []
        for end in (b, c):
            t = distance[a] / (distance[a] - distance[end])
            additions.append(vertices[a] + t[:, None] * (vertices[end] - vertices[a]))
            new.append(offset + np.arange(len(k)))
            offset += len(k)
        d, e = new
        groups[2 - n].append(np.column_stack((a, d, e)))
        groups[n - 1].extend([np.column_stack((d, b, c)), np.column_stack((d, c, e))])
    return np.vstack(additions), np.vstack(groups[0]), np.vstack(groups[1])


def panels(mesh, vertices, tris, normals, base, rules):
    # Rules select successive material regions, from trim to main fabric.
    data = np.column_stack((vertices, normals, np.broadcast_to(base, vertices.shape)))
    for field, tint in rules:
        data, tris, group = partition(data, tris, field(*data[:, :3].T))
        if tint is not None and len(group):
            yield mesh(data[:, :3], group, tint, data[:, 3:6])
    if len(tris):
        yield mesh(data[:, :3], tris, data[:, 6:9], data[:, 3:6])


def sol_outfit(mesh, xyz, tris, normals, skin, color):
    def waist(x):
        return 95.5 + 0.34 * np.abs(x)

    def hem(x):
        return 114 - 0.16 * np.abs(x)

    def mark(x, y, z):
        u = np.abs(x)
        center = 101 + 0.76 * np.minimum(u, 8) + np.maximum(0, u - 8) * 1.79
        return np.minimum.reduce([u - 3.8, z + 1, 1.0 - np.abs(y - center)])

    def upper(x, y, z):
        return np.minimum(132.6 - y, y - hem(x))

    # Separate the arms from the trunk at the armholes using the skin weights.
    arm = xyz[:, 3] > 0.5
    limb = arm[tris].sum(axis=1) >= 2
    body = xyz[:, :3]
    yield from panels(
        mesh,
        body,
        tris[limb],
        normals,
        skin,
        [
            (
                lambda x, y, z: 1.15 - np.abs(y - 122 - 0.48 * (np.abs(x) - 20)),
                color("4f46ac"),
            ),
        ],
    )
    yield from panels(
        mesh,
        body,
        tris[~limb],
        normals,
        skin,
        [
            (lambda x, y, z: 8 - y, None),
            (
                lambda x, y, z: np.minimum(
                    waist(x) - y, np.abs(x) - 13.5 - 0.045 * (y - 95)
                ),
                color("2d5155"),
            ),
            (
                lambda x, y, z: np.minimum(waist(x) - y, y - waist(x) + 3.5),
                color("849659"),
            ),
            (lambda x, y, z: waist(x) - y, color("687c48")),
            (
                lambda x, y, z: np.minimum(upper(x, y, z), hem(x) + 1.05 - y),
                color("6497b0"),
            ),
            (
                lambda x, y, z: np.minimum(upper(x, y, z), x - 7 + 0.2 * (y - 120)),
                color("1f4554"),
            ),
            (
                lambda x, y, z: np.minimum(upper(x, y, z), x - 4 + 0.2 * (y - 120)),
                color("376971"),
            ),
            (upper, color("86a86a")),
            (mark, color("6846bf")),
        ],
    )


def face(points, *, june=False):
    """Preserve nose and jaw depth. Skin, eye shells and cards share one map."""
    x, y, z = points.T
    u = np.abs(x)
    head = smooth(143, 151, y)
    # Fade to zero before the midline so the inner eye corners never fold
    # across the bridge. Scale the socket and eyeball together.
    socket = smooth(0, 2.1, u) * (1 - smooth(4.4, 7.1, u)) * smooth(4, 7, z)
    socket *= np.exp(-(((y - 158.48) / 2.2) ** 2))
    jaw = np.exp(-(((y - 151.3) / 3.9) ** 2)) * smooth(-3, 5, z)
    vx = (
        x * (1 - 0.092 * jaw)
        + np.sign(x) * (u - 3.15) * (0.16 if june else 0.25) * socket
    )
    vy = y + ((0.20 if june else 0.35) * (y - 158.48) + 0.10 * (u - 3.15)) * socket
    scale = 1.04 if june else 1.075
    shaped = np.column_stack((vx * scale, 157 + (vy - 157) * 1.02, z * scale))
    return points + (shaped - points) * head[:, None]


def portrait_color(xyz, skin):
    x, y, z = xyz.T
    # Warm half-tone under the nose and lower lip, small bright bridge.
    base = skin.copy()
    shadow = np.exp(-(((y - 154.6) / 0.45) ** 2) - (x / 1.35) ** 4) * smooth(
        9.1, 10.3, z
    )
    shadow += (
        0.56
        * np.exp(-(((y - 151.08) / 0.38) ** 2) - (x / 1.42) ** 4)
        * smooth(8.6, 9.3, z)
    )
    shadow += (
        0.52
        * np.exp(-(((y - 155.7) / 1.5) ** 2) - ((x - 0.62) / 0.62) ** 2)
        * smooth(9.3, 10.8, z)
    )
    base *= 1 - shadow[:, None] * [0.19, 0.36, 0.39]
    base += np.exp(-(((y - 155.35) / 0.31) ** 2) - ((x + 0.24) / 0.32) ** 2)[
        :, None
    ] * [0.09, 0.12, 0.1]
    return base


def portrait_normals(xyz, normals):
    # Smooth the planes used for cel lighting while retaining the actual
    # nose, lips and eye silhouettes for profiles and cast shadows.
    x, y, z = xyz.T
    mask = smooth(6, 9, z) * smooth(148, 152, y) * (1 - smooth(159, 162, y))
    mask *= 1 - smooth(2.4, 5.5, np.abs(x))
    guide = np.column_stack((x * 0.095, (y - 156) * 0.048, np.ones_like(z)))
    strength = (0.455 * mask)[:, None]
    blended = normals * (1 - strength) + guide * strength
    return blended / np.maximum(1e-9, np.linalg.norm(blended, axis=1, keepdims=True))


def knotted_tee(mesh, xyz, tris, normals, color):
    def neckline(x, y, z):
        return y - 136.3 - 0.055 * x**2

    def arc(x, y, z):
        return y - 122.4 + 0.17 * np.abs(x)

    def bib(x, y, z):
        return np.minimum(
            14.1 + 0.12 * (130 - y) - np.abs(x), 132.5 + 0.22 * np.abs(x) - y
        )

    yield from panels(
        mesh,
        xyz,
        tris,
        normals,
        color("dbc69e"),
        [
            (lambda x, y, z: 110.5 + 0.16 * x - y, None),
            (
                lambda x, y, z: np.minimum(111.05 + 0.16 * x - y, 16 - np.abs(x)),
                color("805635"),
            ),
            (lambda x, y, z: np.minimum(neckline(x, y, z), 10.2 - np.abs(x)), None),
            (
                lambda x, y, z: np.minimum(neckline(x, y, z) + 0.84, 10.6 - np.abs(x)),
                color("9b5426"),
            ),
            (lambda x, y, z: np.minimum(bib(x, y, z), arc(x, y, z)), color("302936")),
            (
                lambda x, y, z: np.minimum(bib(x, y, z) + 0.5, arc(x, y, z) + 0.84),
                color("994626"),
            ),
        ],
    )
