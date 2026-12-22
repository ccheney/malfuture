// Local authoring aid for macOS 14+ with Xcode Command Line Tools. No model downloads.
// swift tools/campaign/check-similarity.swift /tmp/broadcasts [image-directory ...]
import CoreText
import CryptoKit
import Foundation
import UniformTypeIdentifiers
import Vision

let usage = """
  swift tools/campaign/check-similarity.swift OUTPUT_DIR [IMAGE_DIR ...]
  Recursively compare WebP, JPEG and PNG images. Defaults to assets/campaign/broadcasts.
  Writes pairs.pdf and report.json. Review similar compositions by eye.
  Exit 1 for byte duplicates, 2 for errors, 0 otherwise.
  """

// 108 of 126 alternate-take pairs from 21 Ironbloom scenes scored <= 0.50,
// compared with 22 of 9,316 pairs in the original broadcasts. The two vehicle
// angles scored 0.603 and ranked first and second for each other. Include
// such neighbors without flooding review with every shared character or palette.
// At 12 bits, pHash found 38 of those takes and only 1 of 3,360 cross-scene pairs.
struct Thresholds: Encodable {
  let visionRevision = VNGenerateImageFeaturePrintRequestRevision2
  let vision: Float = 0.50
  let neighbor: Float = 0.62
  let hashBits = 12
}

let limits = Thresholds()

struct Failure: Error, CustomStringConvertible {
  let description: String
  init(_ message: String) { description = message }
}

struct ImageRecord: Encodable {
  let path: String
  let sha256: String
  let pHash: String
}

struct Photo {
  let record: ImageRecord
  let hash: UInt64
  let feature: VNFeaturePrintObservation
  let preview: CGImage
}

// A 32 × 32 luminance DCT. Compare the lowest 8 × 8 frequencies against
// their median, excluding the average brightness. This leaves 63 bits.
let basis = (0..<8).map { frequency in
  (0..<32).map { x in cos(Double(2 * x + 1) * Double(frequency) * .pi / 64) }
}

func perceptualHash(_ image: CGImage) throws -> UInt64 {
  var pixels = [UInt8](repeating: 0, count: 32 * 32)
  try pixels.withUnsafeMutableBytes { buffer in
    guard
      let gray = CGContext(
        data: buffer.baseAddress, width: 32, height: 32, bitsPerComponent: 8, bytesPerRow: 32,
        space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue
      )
    else { throw Failure("Could not allocate the grayscale buffer.") }
    gray.interpolationQuality = .high
    gray.draw(image, in: CGRect(x: 0, y: 0, width: 32, height: 32))
  }
  var coefficients: [Double] = []
  for row in basis {
    var sums = [Double](repeating: 0, count: 32)
    for y in 0..<32 {
      for x in 0..<32 { sums[x] += row[y] * Double(pixels[y * 32 + x]) }
    }
    for col in basis {
      let value = zip(sums, col).reduce(0.0) { $0 + $1.0 * $1.1 }
      coefficients.append(abs(value) < 1e-8 ? 0 : value)
    }
  }
  let ac = coefficients.dropFirst()
  let median = ac.sorted()[31]
  return ac.reduce(0) { ($0 << 1) | ($1 > median ? 1 : 0) }
}

// Core Graphics can embed these JPEG previews directly in the PDF, keeping
// the review portable even when hundreds of compositions are flagged.
func preview(_ image: CGImage) throws -> CGImage {
  let data = NSMutableData()
  let jpeg = UTType.jpeg.identifier as CFString
  let failure = Failure("Could not prepare a contact sheet preview.")
  guard let destination = CGImageDestinationCreateWithData(data, jpeg, 1, nil) else { throw failure }
  CGImageDestinationAddImage(
    destination, image, [kCGImageDestinationLossyCompressionQuality: 0.86] as CFDictionary)
  guard CGImageDestinationFinalize(destination), let source = CGDataProvider(data: data),
    let result = CGImage(
      jpegDataProviderSource: source, decode: nil,
      shouldInterpolate: true, intent: .defaultIntent)
  else { throw failure }
  return result
}

func fingerprint(_ url: URL, path: String) throws -> Photo {
  let data = try Data(contentsOf: url, options: .mappedIfSafe)
  let options: [CFString: Any] = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceThumbnailMaxPixelSize: 512,
  ]
  guard let source = CGImageSourceCreateWithData(data as CFData, nil),
    let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
  else { throw Failure("Cannot decode \(path)") }
  let request = VNGenerateImageFeaturePrintRequest()
  request.revision = limits.visionRevision
  request.imageCropAndScaleOption = .scaleFill
  try VNImageRequestHandler(cgImage: image).perform([request])
  guard let feature = request.results?.first else { throw Failure("No Vision result for \(path)") }

  let digest = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
  let hash = try perceptualHash(image)
  let record = ImageRecord(path: path, sha256: digest, pHash: String(format: "%016llx", hash))
  return Photo(record: record, hash: hash, feature: feature, preview: try preview(image))
}

func scan(_ directories: [String]) throws -> [Photo] {
  var photos: [Photo] = []
  var seen = Set<URL>()
  for (index, directory) in directories.enumerated() {
    let root = URL(fileURLWithPath: directory, isDirectory: true).standardizedFileURL
    var readError: Error?
    guard
      let files = FileManager.default.enumerator(
        at: root, includingPropertiesForKeys: [.isRegularFileKey], options: [.skipsHiddenFiles],
        errorHandler: { _, error in
          readError = error
          return false
        }
      )
    else { throw Failure("Cannot read \(directory)") }
    let urls = files.compactMap { $0 as? URL }.filter {
      ["webp", "png", "jpg", "jpeg"].contains($0.pathExtension.lowercased())
    }
    if let readError { throw readError }
    guard !urls.isEmpty else { throw Failure("No WebP, JPEG or PNG images in \(directory)") }
    let prefix = directories.count == 1 ? "" : "\(index + 1)-\(root.lastPathComponent)/"
    for url in urls.sorted(by: { $0.path < $1.path }) {
      guard try url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true,
        seen.insert(url.standardizedFileURL).inserted
      else { continue }
      let path = prefix + url.path.dropFirst(root.path.count + 1)
      photos.append(try autoreleasepool { try fingerprint(url, path: path) })
    }
  }
  guard photos.count >= 2 else { throw Failure("Need at least two images to compare.") }
  return photos
}

struct Pair: Encodable {
  let left: String
  let right: String
  let vision: Float
  let hashBits: Int
  let flags: [String]
  var exact: Bool { flags.contains("SHA-256") }
}

struct Nearest {
  var first = Float.infinity
  var second = Float.infinity

  mutating func include(_ distance: Float) {
    second = min(second, max(first, distance))
    first = min(first, distance)
  }
}

func compare(_ photos: [Photo]) throws -> [Pair] {
  var nearest = [Nearest](repeating: Nearest(), count: photos.count)
  var candidates: [(Int, Int, Float, Int)] = []
  for i in photos.indices {
    let a = photos[i]
    for j in photos.indices.dropFirst(i + 1) {
      let b = photos[j]
      var distance: Float = 0
      try a.feature.computeDistance(&distance, to: b.feature)
      let bits = (a.hash ^ b.hash).nonzeroBitCount
      nearest[i].include(distance)
      nearest[j].include(distance)
      if distance <= limits.neighbor || bits <= limits.hashBits || a.record.sha256 == b.record.sha256 {
        candidates.append((i, j, distance, bits))
      }
    }
  }
  var pairs: [Pair] = []
  for (i, j, distance, bits) in candidates {
    let a = photos[i].record
    let b = photos[j].record
    var flags: [String] = []
    if a.sha256 == b.sha256 { flags.append("SHA-256") }
    if bits <= limits.hashBits { flags.append("pHash") }
    // For the wider threshold, require a top-two match in both directions
    // and a first-place match in at least one direction. Allow tied scores.
    if distance <= limits.vision {
      flags.append("Vision")
    } else if distance <= limits.neighbor,
      distance <= min(nearest[i].second, nearest[j].second),
      distance <= max(nearest[i].first, nearest[j].first)
    {
      flags.append("Neighbor")
    }
    if !flags.isEmpty {
      pairs.append(Pair(left: a.path, right: b.path, vision: distance, hashBits: bits, flags: flags))
    }
  }
  return pairs.sorted { a, b in
    if a.exact != b.exact { return a.exact }
    return a.vision < b.vision
  }
}

struct Report: Encodable {
  let directories: [String]
  let thresholds = limits
  let images: [ImageRecord]
  let comparisons: Int
  let exactPairs: Int
  let pairs: [Pair]
}

func contactSheets(_ report: Report, photos: [Photo], to url: URL) throws {
  let previews = Dictionary(uniqueKeysWithValues: photos.map { ($0.record.path, $0.preview) })
  var page = CGRect(x: 0, y: 0, width: 960, height: 1230)
  guard let pdf = CGContext(url as CFURL, mediaBox: &page, nil)
  else { throw Failure("Cannot write \(url.path)") }
  let font = CTFontCreateWithName("Menlo" as CFString, 13, nil)
  let accent = CGColor(red: 0.0, green: 0.32, blue: 0.44, alpha: 1)
  func label(_ text: String, x: CGFloat, y: CGFloat, width: Double = 920, color: CGColor = .black) {
    let string = NSAttributedString(
      string: text,
      attributes: [
        NSAttributedString.Key(kCTFontAttributeName as String): font,
        NSAttributedString.Key(kCTForegroundColorAttributeName as String): color,
      ])
    let line = CTLineCreateWithAttributedString(string)
    pdf.textPosition = CGPoint(x: x, y: y)
    CTLineDraw(CTLineCreateTruncatedLine(line, width, .middle, nil) ?? line, pdf)
  }
  let pages = max(1, (report.pairs.count + 3) / 4)
  for pageIndex in 0..<pages {
    pdf.beginPDFPage(nil)
    label(
      "Campaign stills    \(report.images.count) images    \(report.exactPairs) exact pairs    "
        + "\(report.pairs.count - report.exactPairs) for review    Page \(pageIndex + 1)/\(pages)",
      x: 20, y: 1200)
    label(
      "Lower distances mean closer matches. Only equal SHA-256 digests fail automatically.",
      x: 20, y: 1180)
    for (row, pair) in report.pairs.dropFirst(4 * pageIndex).prefix(4).enumerated() {
      let y = CGFloat(885 - 290 * row)
      let status = pair.exact ? "EXACT" : "REVIEW"
      let score = String(format: "%.4f", pair.vision)
      label(
        "#\(4 * pageIndex + row + 1)  \(status)  \(pair.flags.joined(separator: " + "))"
          + "     Vision \(score)    pHash \(pair.hashBits)/63", x: 20, y: y + 265, color: accent)
      for (column, path) in [pair.left, pair.right].enumerated() {
        let x = CGFloat(20 + 468 * column)
        let image = previews[path]!
        let scale = min(452 / CGFloat(image.width), 240 / CGFloat(image.height))
        let w = CGFloat(image.width) * scale
        let h = CGFloat(image.height) * scale
        pdf.draw(image, in: CGRect(x: x + (452 - w) / 2, y: y + 136 - h / 2, width: w, height: h))
        label(path, x: x, y: y, width: 452)
      }
    }
    pdf.endPDFPage()
  }
  pdf.closePDF()
}

let args = Array(CommandLine.arguments.dropFirst())
if args.isEmpty || args.contains("--help") {
  print(usage)
  exit(args.isEmpty ? 2 : 0)
}

do {
  let output = URL(fileURLWithPath: args[0], isDirectory: true)
  let directories = args.count == 1 ? ["assets/campaign/broadcasts"] : Array(args.dropFirst())
  let photos = try scan(directories)
  let pairs = try compare(photos)
  let report = Report(
    directories: directories, images: photos.map(\.record),
    comparisons: photos.count * (photos.count - 1) / 2,
    exactPairs: pairs.filter(\.exact).count, pairs: pairs
  )
  try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
  try contactSheets(report, photos: photos, to: output.appendingPathComponent("pairs.pdf"))
  let encoder = JSONEncoder()
  encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
  try encoder.encode(report).write(to: output.appendingPathComponent("report.json"), options: .atomic)
  print(
    "\(photos.count) images, \(report.comparisons) comparisons, \(report.exactPairs) exact pairs, "
      + "\(pairs.count - report.exactPairs) pairs for human review in \(output.path)/pairs.pdf")
  exit(report.exactPairs > 0 ? 1 : 0)
} catch {
  FileHandle.standardError.write(Data("Campaign audit failed. \(error)\n".utf8))
  exit(2)
}
