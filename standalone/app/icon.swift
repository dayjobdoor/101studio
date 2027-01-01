// Draws the app's icon in every size a Mac asks for, into the folder given: a record in the studio's colours.
import AppKit

let folder = URL(filePath: CommandLine.arguments[1])
func draw(_ size: Int, _ name: String) {
	let bits = NSBitmapImageRep(
		bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true,
		isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
	NSGraphicsContext.saveGraphicsState()
	NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bits)
	let one = CGFloat(size) / 1024
	func disc(_ radius: CGFloat, _ colour: NSColor) {
		colour.setFill()
		NSBezierPath(ovalIn: NSRect(x: (512 - radius) * one, y: (512 - radius) * one, width: radius * 2 * one, height: radius * 2 * one)).fill()
	}
	func colour(_ hex: Int, _ alpha: CGFloat = 1) -> NSColor {
		NSColor(red: CGFloat(hex >> 16) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: alpha)
	}
	let plate = NSBezierPath(
		roundedRect: NSRect(x: 100 * one, y: 100 * one, width: 824 * one, height: 824 * one), xRadius: 185 * one, yRadius: 185 * one)
	NSGradient(starting: colour(0x2B3038), ending: colour(0x14171B))!.draw(in: plate, angle: -90)
	disc(340, colour(0x0A0B0D))
	for radius in stride(from: CGFloat(325), to: 165, by: -20) {
		disc(radius, colour(0x2A2E35))
		disc(radius - 4, colour(0x0D0F12))
	}
	disc(150, colour(0xE9B23C))
	disc(112, colour(0x2F8F4E))
	disc(74, colour(0xC8372D))
	disc(20, colour(0x0A0B0D))
	NSGraphicsContext.restoreGraphicsState()
	try! bits.representation(using: .png, properties: [:])!.write(to: folder.appending(path: name))
}
for size in [16, 32, 128, 256, 512] {
	draw(size, "icon_\(size)x\(size).png")
	draw(size * 2, "icon_\(size)x\(size)@2x.png")
}
