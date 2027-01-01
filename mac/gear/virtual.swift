// A MIDI controller that isn't there, for tests: a source and a destination of the name given. A line of numbers is played
// by it; what is sent to it is printed.
import CoreMIDI
import Foundation

setvbuf(stdout, nil, _IONBF, 0)
var (client, source, destination) = (MIDIClientRef(), MIDIEndpointRef(), MIDIEndpointRef())
let name = CommandLine.arguments[1] as CFString
MIDIClientCreateWithBlock("test" as CFString, &client, nil)
MIDISourceCreate(client, name, &source)
MIDIDestinationCreateWithBlock(client, name, &destination) { list, _ in
	for packet in list.unsafeSequence() {
		let length = Int(packet.pointee.length)
		let start = UnsafeRawPointer(packet).advanced(by: MemoryLayout<MIDIPacket>.offset(of: \MIDIPacket.data)!)
		let bytes = Array(UnsafeRawBufferPointer(start: start, count: length))
		print(bytes.map(String.init).joined(separator: " "))
	}
}
Thread.detachNewThread {
	while let line = readLine() {
		let bytes = line.split(separator: " ").compactMap { UInt8($0) }
		let room = bytes.count + 1024
		var list = [UInt8](repeating: 0, count: room)
		list.withUnsafeMutableBytes { raw in
			let packets = raw.baseAddress!.assumingMemoryBound(to: MIDIPacketList.self)
			_ = MIDIPacketListAdd(packets, room, MIDIPacketListInit(packets), 0, bytes.count, bytes)
			MIDIReceived(source, packets)
		}
	}
	exit(0)
}
RunLoop.main.run()
