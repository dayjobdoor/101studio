// The studio's line to MIDI controllers and audio devices: CoreMIDI and CoreAudio, spoken to as lines of JSON. It says
// which ports and devices there are, each time they change, and every MIDI message as it arrives; it sends MIDI and sets
// the Mac's output, input and sample rate when told to; and it reads control records and CDs from a sound input, so that
// turntables work the decks. `gear.ts` builds and runs it. It ends when its input closes.
import CoreAudio
import CoreMIDI
import Foundation

setvbuf(stdout, nil, _IONBF, 0)
let writing = DispatchQueue(label: "write")
func say(_ message: [String: Any]) {
	guard let data = try? JSONSerialization.data(withJSONObject: message, options: [.sortedKeys]) else { return }
	writing.async { FileHandle.standardOutput.write(data + Data([10])) }
}

// MARK: MIDI

var client = MIDIClientRef()
var input = MIDIPortRef()
var output = MIDIPortRef()
var connected = Set<MIDIEndpointRef>()

func text(_ object: MIDIObjectRef, _ property: CFString) -> String {
	var value: Unmanaged<CFString>?
	guard MIDIObjectGetStringProperty(object, property, &value) == noErr else { return "" }
	return (value?.takeRetainedValue() as String?) ?? ""
}
func number(_ object: MIDIObjectRef, _ property: CFString) -> Int32 {
	var value: Int32 = 0
	return MIDIObjectGetIntegerProperty(object, property, &value) == noErr ? value : 0
}
let sources = { (0..<MIDIGetNumberOfSources()).map(MIDIGetSource) }
let destinations = { (0..<MIDIGetNumberOfDestinations()).map(MIDIGetDestination) }
func row(_ end: MIDIEndpointRef) -> [String: Any] {
	["id": String(number(end, kMIDIPropertyUniqueID)), "name": text(end, kMIDIPropertyDisplayName)]
}

func readPorts() {
	let here = Set(sources())
	for gone in connected.subtracting(here) { connected.remove(gone) }
	for end in here.subtracting(connected) {
		// The port's id travels with its messages.
		let mark = UnsafeMutableRawPointer(bitPattern: UInt(UInt32(bitPattern: number(end, kMIDIPropertyUniqueID))))
		if MIDIPortConnectSource(input, end, mark) == noErr { connected.insert(end) }
	}
	say(["t": "ports", "in": sources().map(row), "out": destinations().map(row)])
}

let changed: MIDINotifyBlock = { note in
	if note.pointee.messageID == .msgSetupChanged { readPorts() }
}
let heard: MIDIReadBlock = { list, mark in
	let id = String(Int32(bitPattern: UInt32(truncatingIfNeeded: UInt(bitPattern: mark))))
	let at = Date().timeIntervalSince1970 * 1000
	for packet in list.unsafeSequence() {
		// A packet may be longer than the 256 bytes its type is declared with: an instrument's memory comes in long ones.
		let length = Int(packet.pointee.length)
		let start = UnsafeRawPointer(packet).advanced(by: MemoryLayout<MIDIPacket>.offset(of: \MIDIPacket.data)!)
		let bytes = Array(UnsafeRawBufferPointer(start: start, count: length))
		say(["t": "midi", "p": id, "d": bytes.map { Int($0) }, "at": at])
	}
}

func send(_ bytes: [UInt8], to id: String) {
	guard !bytes.isEmpty, let end = destinations().first(where: { String(number($0, kMIDIPropertyUniqueID)) == id })
	else { return }
	// A system exclusive message goes whole; short ones, of three bytes, in small lists that surely fit.
	let step = bytes[0] == 0xF0 ? bytes.count : 60 * 3
	for start in stride(from: 0, to: bytes.count, by: step) {
		let part = Array(bytes[start..<min(start + step, bytes.count)])
		let room = max(2048, part.count + 64)
		var list = [UInt8](repeating: 0, count: room)
		list.withUnsafeMutableBytes { raw in
			let packets = raw.baseAddress!.assumingMemoryBound(to: MIDIPacketList.self)
			_ = MIDIPacketListAdd(packets, room, MIDIPacketListInit(packets), 0, part.count, part)
			MIDISend(output, end, packets)
		}
	}
}

// MARK: Audio

let system = AudioObjectID(kAudioObjectSystemObject)
func address(_ selector: AudioObjectPropertySelector, _ scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal)
	-> AudioObjectPropertyAddress
{
	AudioObjectPropertyAddress(mSelector: selector, mScope: scope, mElement: kAudioObjectPropertyElementMain)
}
func readValue<T>(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector, _ start: T) -> T? {
	var at = address(selector)
	var value = start
	var size = UInt32(MemoryLayout<T>.size)
	return withUnsafeMutablePointer(to: &value) { AudioObjectGetPropertyData(object, &at, 0, nil, &size, $0) } == noErr
		? value : nil
}
func words(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector) -> String { words(object, address(selector)) }
func words(_ object: AudioObjectID, _ where: AudioObjectPropertyAddress) -> String {
	var at = `where`
	var value: Unmanaged<CFString>?
	var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
	guard AudioObjectGetPropertyData(object, &at, 0, nil, &size, &value) == noErr else { return "" }
	return (value?.takeRetainedValue() as String?) ?? ""
}
func devices() -> [AudioObjectID] {
	var at = address(kAudioHardwarePropertyDevices)
	var size: UInt32 = 0
	guard AudioObjectGetPropertyDataSize(system, &at, 0, nil, &size) == noErr else { return [] }
	var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
	return AudioObjectGetPropertyData(system, &at, 0, nil, &size, &ids) == noErr ? ids : []
}
func channels(_ device: AudioObjectID, _ scope: AudioObjectPropertyScope) -> Int {
	var at = address(kAudioDevicePropertyStreamConfiguration, scope)
	var size: UInt32 = 0
	guard AudioObjectGetPropertyDataSize(device, &at, 0, nil, &size) == noErr, size > 0 else { return 0 }
	let raw = UnsafeMutableRawPointer.allocate(byteCount: Int(size), alignment: 16)
	defer { raw.deallocate() }
	guard AudioObjectGetPropertyData(device, &at, 0, nil, &size, raw) == noErr else { return 0 }
	return UnsafeMutableAudioBufferListPointer(raw.assumingMemoryBound(to: AudioBufferList.self))
		.reduce(0) { $0 + Int($1.mNumberChannels) }
}
func rates(_ device: AudioObjectID) -> [Double] {
	var at = address(kAudioDevicePropertyAvailableNominalSampleRates)
	var size: UInt32 = 0
	guard AudioObjectGetPropertyDataSize(device, &at, 0, nil, &size) == noErr else { return [] }
	var ranges = [AudioValueRange](repeating: .init(), count: Int(size) / MemoryLayout<AudioValueRange>.size)
	guard AudioObjectGetPropertyData(device, &at, 0, nil, &size, &ranges) == noErr else { return [] }
	return [44100, 48000, 88200, 96000, 176400, 192000].filter { rate in
		ranges.contains { $0.mMinimum <= rate && rate <= $0.mMaximum }
	}
}
func kind(_ device: AudioObjectID) -> String {
	switch readValue(device, kAudioDevicePropertyTransportType, UInt32(0)) ?? 0 {
	case kAudioDeviceTransportTypeBuiltIn: return "built-in"
	case kAudioDeviceTransportTypeUSB: return "usb"
	case kAudioDeviceTransportTypeBluetooth, kAudioDeviceTransportTypeBluetoothLE: return "bluetooth"
	case kAudioDeviceTransportTypeAggregate, kAudioDeviceTransportTypeAutoAggregate: return "aggregate"
	case kAudioDeviceTransportTypeThunderbolt, kAudioDeviceTransportTypePCI: return "thunderbolt"
	case kAudioDeviceTransportTypeFireWire: return "firewire"
	case kAudioDeviceTransportTypeVirtual: return "virtual"
	case kAudioDeviceTransportTypeHDMI, kAudioDeviceTransportTypeDisplayPort: return "screen"
	case kAudioDeviceTransportTypeAirPlay: return "airplay"
	case kAudioDeviceTransportTypeContinuityCaptureWired, kAudioDeviceTransportTypeContinuityCaptureWireless: return "phone"
	default: return "other"
	}
}

/// What the driver calls each channel; "" where it says nothing.
func channelNames(_ device: AudioObjectID, _ scope: AudioObjectPropertyScope, _ count: Int) -> [String] {
	(0..<min(count, 256)).map { channel in channelName(device, scope, UInt32(channel + 1)) }
}
func channelName(_ device: AudioObjectID, _ scope: AudioObjectPropertyScope, _ element: UInt32) -> String {
	words(
		device,
		AudioObjectPropertyAddress(mSelector: kAudioObjectPropertyElementName, mScope: scope, mElement: element))
}

func readDevices() {
	let rows: [[String: Any]] = devices().compactMap { device in
		let (ins, outs) = (channels(device, kAudioObjectPropertyScopeInput), channels(device, kAudioObjectPropertyScopeOutput))
		if ins + outs == 0 { return nil }
		return [
			"id": words(device, kAudioDevicePropertyDeviceUID), "name": words(device, kAudioObjectPropertyName),
			"kind": kind(device), "ins": ins, "outs": outs,
			"rate": readValue(device, kAudioDevicePropertyNominalSampleRate, Double(0)) ?? 0, "rates": rates(device),
			"maker": words(device, kAudioObjectPropertyManufacturer),
			"inNames": channelNames(device, kAudioObjectPropertyScopeInput, ins),
			"outNames": channelNames(device, kAudioObjectPropertyScopeOutput, outs),
		]
	}
	let chosen = { (selector: AudioObjectPropertySelector) in
		readValue(system, selector, AudioObjectID(0)).map { words($0, kAudioDevicePropertyDeviceUID) } ?? ""
	}
	say([
		"t": "audio", "devices": rows, "output": chosen(kAudioHardwarePropertyDefaultOutputDevice),
		"input": chosen(kAudioHardwarePropertyDefaultInputDevice),
	])
}
func device(_ id: String) -> AudioObjectID? { devices().first { words($0, kAudioDevicePropertyDeviceUID) == id } }
func set<T>(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector, _ value: T) {
	var at = address(selector)
	var value = value
	let code = withUnsafePointer(to: &value) {
		AudioObjectSetPropertyData(object, &at, 0, nil, UInt32(MemoryLayout<T>.size), $0)
	}
	if code != noErr { say(["t": "problem", "words": "CoreAudio \(code)"]) }
}
var watched = Set<AudioObjectID>()
func watch(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector) {
	var at = address(selector)
	AudioObjectAddPropertyListenerBlock(object, &at, .main) { _, _ in
		watchRates()
		readDevices()
	}
}
func watchRates() {
	let here = devices()
	// One that is plugged in again may come under the number it had.
	watched.formIntersection(here)
	for device in here where watched.insert(device).inserted {
		watch(device, kAudioDevicePropertyNominalSampleRate)
	}
}

// MARK: What a device lets one set

/// The controls a device's driver offers any program: levels, mutes, preamps, clocks. They are what the Mac's own
/// "Audio MIDI Setup" shows, and more. 48 V is told and never set from here.
final class DeviceControls {
	private struct One {
		let object: AudioObjectID
		let id: String
		let value: AudioObjectPropertySelector
		let items: [UInt32]
		let locked: Bool
	}
	private var uid = ""
	private var controls: [One] = []
	private var listening: [(AudioObjectID, AudioObjectPropertyAddress, AudioObjectPropertyListenerBlock)] = []
	private var rebuilding = false

	func show(_ id: String) {
		forget()
		uid = id
		read()
	}
	func forget() {
		for (object, place, block) in listening {
			var at = place
			AudioObjectRemovePropertyListenerBlock(object, &at, .main, block)
		}
		(listening, controls, uid) = ([], [], "")
	}

	private func listen(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector, _ then: @escaping () -> Void) {
		var at = address(selector, kAudioObjectPropertyScopeWildcard)
		at.mElement = kAudioObjectPropertyElementWildcard
		let block: AudioObjectPropertyListenerBlock = { _, _ in then() }
		if AudioObjectAddPropertyListenerBlock(object, &at, .main, block) == noErr { listening.append((object, at, block)) }
	}
	private func canSet(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector) -> Bool {
		var at = address(selector)
		var can: DarwinBoolean = false
		return AudioObjectIsPropertySettable(object, &at, &can) == noErr && can.boolValue
	}
	private func list(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector) -> [UInt32] {
		var at = address(selector)
		var size: UInt32 = 0
		guard AudioObjectGetPropertyDataSize(object, &at, 0, nil, &size) == noErr, size > 0 else { return [] }
		var ids = [UInt32](repeating: 0, count: Int(size) / 4)
		return AudioObjectGetPropertyData(object, &at, 0, nil, &size, &ids) == noErr ? ids : []
	}
	private func itemName(_ object: AudioObjectID, _ item: UInt32) -> String {
		var at = address(kAudioSelectorControlPropertyItemName)
		var item = item
		var value: Unmanaged<CFString>?
		var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
		guard AudioObjectGetPropertyData(object, &at, 4, &item, &size, &value) == noErr else { return "" }
		return (value?.takeRetainedValue() as String?) ?? ""
	}

	private func kindOf(_ type: UInt32, input: Bool) -> String {
		switch type {
		case kAudioVolumeControlClassID: return input ? "gain" : "level"
		case kAudioLFEVolumeControlClassID: return "level"
		case kAudioMuteControlClassID, kAudioLFEMuteControlClassID: return "mute"
		case kAudioSoloControlClassID: return "solo"
		case kAudioPhantomPowerControlClassID: return "phantom"
		case kAudioPhaseInvertControlClassID: return "phase"
		case kAudioTalkbackControlClassID: return "talkback"
		case kAudioDataSourceControlClassID, kAudioDataDestinationControlClassID: return "source"
		case kAudioClockSourceControlClassID: return "clock"
		case kAudioHighPassFilterControlClassID: return "lowcut"
		case kAudioStereoPanControlClassID: return "pan"
		default: return "other"
		}
	}

	private func read() {
		guard let found = device(uid) else {
			say(["t": "mixer", "id": uid, "strips": [], "values": [:]])
			return
		}
		for (object, place, block) in listening {
			var at = place
			AudioObjectRemovePropertyListenerBlock(object, &at, .main, block)
		}
		(listening, controls) = ([], [])
		listen(found, kAudioObjectPropertyControlList) { [weak self] in self?.readSoon() }
		var strips: [(key: String, side: String, element: UInt32, controls: [[String: Any]])] = []
		var seen: [String: Int] = [:]
		for object in list(found, kAudioObjectPropertyControlList).prefix(1_500) {
			let type = readValue(object, kAudioObjectPropertyClass, UInt32(0)) ?? 0
			let base = readValue(object, kAudioObjectPropertyBaseClass, UInt32(0)) ?? 0
			let scope = readValue(object, kAudioControlPropertyScope, UInt32(0)) ?? 0
			let element = readValue(object, kAudioControlPropertyElement, UInt32(0)) ?? 0
			let side =
				scope == kAudioObjectPropertyScopeInput
				? "input"
				: scope == kAudioObjectPropertyScopeOutput
					? "output" : scope == kAudioObjectPropertyScopePlayThrough ? "playback" : "device"
			let what = kindOf(type, input: side == "input")
			var row: [String: Any] = ["what": what, "name": words(object, kAudioObjectPropertyName), "choices": [String]()]
			var value: AudioObjectPropertySelector
			var items: [UInt32] = []
			let isA = { (one: UInt32) in type == one || base == one }
			if isA(kAudioLevelControlClassID) {
				value = kAudioLevelControlPropertyDecibelValue
				let range = readValue(object, kAudioLevelControlPropertyDecibelRange, AudioValueRange()) ?? .init()
				guard range.mMaximum > range.mMinimum else { continue }
				row.merge(["kind": "slider", "low": range.mMinimum, "high": range.mMaximum]) { $1 }
			} else if isA(kAudioStereoPanControlClassID) {
				value = kAudioStereoPanControlPropertyValue
				row.merge(["kind": "slider", "low": -1, "high": 1]) { $1 }
			} else if isA(kAudioSelectorControlClassID) {
				value = kAudioSelectorControlPropertyCurrentItem
				items = Array(list(object, kAudioSelectorControlPropertyAvailableItems).prefix(100))
				guard items.count > 1 else { continue }
				row.merge([
					"kind": "choice", "low": 0, "high": items.count - 1,
					"choices": items.enumerated().map { i, item in
						let name = itemName(object, item)
						return name.isEmpty ? "\(i + 1)" : name
					},
				]) { $1 }
			} else if isA(kAudioBooleanControlClassID), type != kAudioJackControlClassID, type != kAudioClipLightControlClassID {
				value = kAudioBooleanControlPropertyValue
				row.merge(["kind": "switch", "low": 0, "high": 1]) { $1 }
			} else {
				continue
			}
			let plain = "\(side)-\(element)-\(what)-\(type)"
			seen[plain, default: 0] += 1
			let id = "\(plain)-\(seen[plain] ?? 1)"
			// 48 V, also where a driver offers it as a switch like any other.
			let name = words(object, kAudioObjectPropertyName)
			let isPower = what == "phantom" || name.range(of: "phantom|48 ?V", options: [.regularExpression, .caseInsensitive]) != nil
			let locked = isPower || !canSet(object, value)
			row["id"] = id
			row["locked"] = locked
			controls.append(One(object: object, id: id, value: value, items: items, locked: locked))
			listen(object, value) { [weak self] in self?.tell(id) }
			let key = "\(side)-\(element)"
			if let at = strips.firstIndex(where: { $0.key == key }) {
				strips[at].controls.append(row)
			} else {
				strips.append((key, side, element, [row]))
			}
		}
		strips.sort { ($0.side, $0.element) < ($1.side, $1.element) }
		let named = strips.map { strip -> [String: Any] in
			let scope =
				strip.side == "output" ? kAudioObjectPropertyScopeOutput : kAudioObjectPropertyScopeInput
			return [
				"id": strip.key, "side": strip.side, "element": Int(strip.element), "controls": strip.controls,
				"name": strip.element == 0 ? "" : channelName(found, scope, strip.element),
			]
		}
		say([
			"t": "mixer", "id": uid, "strips": named,
			"values": Dictionary(uniqueKeysWithValues: controls.compactMap { one in valueOf(one).map { (one.id, $0) } }),
		])
	}
	/// A driver that takes its controls away and gives new ones says so many times in a row.
	private func readSoon() {
		guard !rebuilding else { return }
		rebuilding = true
		DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self] in
			self?.rebuilding = false
			if self?.uid.isEmpty == false { self?.read() }
		}
	}

	private func valueOf(_ one: One) -> Double? {
		if !one.items.isEmpty {
			return readValue(one.object, one.value, UInt32(0)).flatMap { one.items.firstIndex(of: $0) }.map(Double.init)
		}
		if one.value == kAudioBooleanControlPropertyValue {
			return readValue(one.object, one.value, UInt32(0)).map { $0 == 0 ? 0 : 1 }
		}
		guard let value = readValue(one.object, one.value, Float32(0)), value.isFinite else { return nil }
		return one.value == kAudioStereoPanControlPropertyValue ? Double(value) * 2 - 1 : Double(value)
	}
	private func tell(_ id: String) {
		guard let one = controls.first(where: { $0.id == id }), let value = valueOf(one) else { return }
		say(["t": "level", "id": uid, "values": [id: value]])
	}

	func put(_ id: String, _ value: Double) {
		guard let one = controls.first(where: { $0.id == id }), !one.locked, value.isFinite else { return }
		if !one.items.isEmpty {
			let place = Int(value)
			if one.items.indices.contains(place) { set(one.object, one.value, one.items[place]) }
		} else if one.value == kAudioBooleanControlPropertyValue {
			set(one.object, one.value, UInt32(value >= 0.5 ? 1 : 0))
		} else if one.value == kAudioStereoPanControlPropertyValue {
			set(one.object, one.value, Float32(min(1, max(0, (value + 1) / 2))))
		} else {
			let range = readValue(one.object, kAudioLevelControlPropertyDecibelRange, AudioValueRange()) ?? .init()
			set(one.object, one.value, Float32(min(range.mMaximum, max(range.mMinimum, value))))
		}
		// Not every driver tells its own changes.
		tell(id)
	}
}
let deviceControls = DeviceControls()

// MARK: Control records

/// Control records carry a steady tone of this many waves a second, whose right channel runs a quarter of a wave ahead of the
/// left one. Taken as the two sides of a point, the channels draw a circle: a wave is one turn of it, and a record that is
/// pulled back turns it the other way. How far the point has turned is how far the record has moved.
let wavesPerSecond = 1000.0

/// Follows how a record moves. What else is written in its tone is not read: where the needle lies is not known.
final class RecordReader {
	private let rate: Double
	private let keeps: Double
	private var last = (left: 0.0, right: 0.0)
	private var point = (x: 0.0, y: 0.0)
	private var turns = 0.0
	private var power = 0.0
	private var frames = 0

	init(rate: Double) {
		self.rate = rate
		// A high pass of first order, at 100 Hz: the rumble of a turntable and the hum of the mains lie below. It shifts both
		// channels alike, so the circle stays one.
		keeps = exp(-2 * .pi * 100 / rate)
	}

	func hear(left: Double, right: Double) {
		let was = point
		point = (x: right - last.right + keeps * was.x, y: left - last.left + keeps * was.y)
		last = (left, right)
		// The angle from the point before to this one, by their cross and dot products.
		turns += atan2(was.x * point.y - was.y * point.x, was.x * point.x + was.y * point.y) / (2 * .pi)
		power += point.x * point.x + point.y * point.y
		frames += 1
	}

	/// What happened since the last call: speed (1 is the record's own, back is minus), over how many seconds, and how loud.
	func report() -> [String: Any] {
		let seconds = Double(max(1, frames)) / rate
		let level = (power / Double(max(1, frames))).squareRoot()
		let speed = turns / wavesPerSecond / seconds
		(turns, power, frames) = (0, 0, 0)
		return [
			"s": (speed * 10_000).rounded() / 10_000, "w": seconds, "l": (level * 10_000).rounded() / 10_000,
		]
	}
}

/// Reads records on pairs of a device's input channels, one for each deck.
final class Turntables {
	private var device: AudioObjectID = 0
	private var procedure: AudioDeviceIOProcID?
	private var rateChanged: AudioObjectPropertyListenerBlock?
	private let line = DispatchQueue(label: "turntables", qos: .userInteractive)

	func start(_ id: String, _ decks: [(name: String, first: Int)]) {
		stop()
		guard let found = (devices().first { words($0, kAudioDevicePropertyDeviceUID) == id }) else {
			say(["t": "problem", "words": "that input is gone"])
			return
		}
		let rate = readValue(found, kAudioDevicePropertyNominalSampleRate, Double(0)) ?? 48000
		set(found, kAudioDevicePropertyBufferFrameSize, UInt32(128))
		let readers = decks.map { (name: $0.name, first: $0.first, reader: RecordReader(rate: rate)) }
		let every = Int(rate * 0.005)
		var waited = 0
		let made = AudioDeviceCreateIOProcIDWithBlock(&procedure, found, line) { _, input, _, _, _ in
			let buffers = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input))
			// A device gives its channels interleaved in one buffer, or in several.
			var channels: [(data: UnsafePointer<Float>, stride: Int)] = []
			var frames = 0
			for buffer in buffers {
				guard let data = buffer.mData else { continue }
				let count = Int(buffer.mNumberChannels)
				frames = Int(buffer.mDataByteSize) / 4 / max(1, count)
				let samples = data.assumingMemoryBound(to: Float.self)
				for channel in 0..<count { channels.append((UnsafePointer(samples + channel), count)) }
			}
			for deck in readers where deck.first + 1 < channels.count {
				let (left, right) = (channels[deck.first], channels[deck.first + 1])
				for i in 0..<frames {
					deck.reader.hear(left: Double(left.data[i * left.stride]), right: Double(right.data[i * right.stride]))
				}
			}
			waited += frames
			guard waited >= every else { return }
			waited = 0
			let at = Date().timeIntervalSince1970 * 1000
			for deck in readers {
				say(deck.reader.report().merging(["t": "record", "d": deck.name, "at": at]) { one, _ in one })
			}
		}
		device = found
		let started = procedure.map { AudioDeviceStart(found, $0) } ?? made
		guard made == noErr, started == noErr else {
			stop()
			say(["t": "problem", "words": "that input can't be read (CoreAudio \(started))"])
			return
		}
		// A reader counts time by the rate it began with: at another one, every speed would be off.
		let again: AudioObjectPropertyListenerBlock = { [weak self] _, _ in
			guard let self, self.device == found, self.procedure != nil,
				readValue(found, kAudioDevicePropertyNominalSampleRate, Double(0)) != rate
			else { return }
			self.start(id, decks)
		}
		var at = address(kAudioDevicePropertyNominalSampleRate)
		if AudioObjectAddPropertyListenerBlock(found, &at, .main, again) == noErr { rateChanged = again }
	}

	func stop() {
		if let listener = rateChanged {
			var at = address(kAudioDevicePropertyNominalSampleRate)
			AudioObjectRemovePropertyListenerBlock(device, &at, .main, listener)
			rateChanged = nil
		}
		guard let running = procedure else { return }
		AudioDeviceStop(device, running)
		AudioDeviceDestroyIOProcID(device, running)
		procedure = nil
	}
}
let turntables = Turntables()

// For tests: reads a record from 32-bit float stereo samples on its input, and prints a report for every 5 ms.
if CommandLine.arguments.count > 2, CommandLine.arguments[1] == "read-record", let rate = Double(CommandLine.arguments[2]) {
	let samples = FileHandle.standardInput.readDataToEndOfFile().withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
	let reader = RecordReader(rate: rate)
	let every = Int(rate * 0.005)
	for i in 0..<(samples.count / 2) {
		reader.hear(left: Double(samples[i * 2]), right: Double(samples[i * 2 + 1]))
		if (i + 1) % every == 0 { say(reader.report()) }
	}
	writing.sync {}
	exit(0)
}

// MARK: Orders

func obey(_ order: [String: Any]) {
	let id = order["id"] as? String ?? ""
	switch order["do"] as? String {
	case "send": send((order["bytes"] as? [Int] ?? []).map { UInt8(clamping: $0) }, to: id)
	case "output": if let it = device(id) { set(system, kAudioHardwarePropertyDefaultOutputDevice, it) }
	case "input": if let it = device(id) { set(system, kAudioHardwarePropertyDefaultInputDevice, it) }
	case "rate":
		if let it = device(id), let rate = order["rate"] as? Double { set(it, kAudioDevicePropertyNominalSampleRate, rate) }
	case "records":
		let decks = (order["decks"] as? [[String: Any]] ?? []).compactMap { one -> (name: String, first: Int)? in
			guard let name = one["deck"] as? String, let first = one["first"] as? Int else { return nil }
			return (name, first)
		}
		if decks.isEmpty { turntables.stop() } else { turntables.start(id, decks) }
	case "mixer": if id.isEmpty { deviceControls.forget() } else { deviceControls.show(id) }
	case "set": deviceControls.put(order["control"] as? String ?? "", order["value"] as? Double ?? .nan)
	default: break
	}
}

let made = MIDIClientCreateWithBlock("101 Studio" as CFString, &client, changed)
if made == noErr {
	MIDIInputPortCreateWithBlock(client, "in" as CFString, &input, heard)
	MIDIOutputPortCreate(client, "out" as CFString, &output)
	readPorts()
} else {
	say(["t": "problem", "words": "CoreMIDI \(made)"])
}
for selector in [
	kAudioHardwarePropertyDevices, kAudioHardwarePropertyDefaultOutputDevice, kAudioHardwarePropertyDefaultInputDevice,
] { watch(system, selector) }
watchRates()
readDevices()

Thread.detachNewThread {
	while let line = readLine() {
		guard let order = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any] else { continue }
		DispatchQueue.main.async { obey(order) }
	}
	exit(0)
}
RunLoop.main.run()
