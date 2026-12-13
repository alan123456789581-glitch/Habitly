import Foundation

struct Habit: Identifiable, Codable, Hashable {
    let id: UUID
    var name: String
    var frequency: Frequency
    var startTime: Date?
    var endTime: Date?
    var xp: Int
    var logs: Set<String>

    var isAllDay: Bool { startTime == nil || endTime == nil }
}

enum Frequency: Codable, Hashable {
    case daily
    case weekly(Set<Int>)
    case custom(String)
}

struct Schedule: Identifiable, Codable, Hashable {
    let id: UUID
    var date: Date
    var habitID: UUID
    var note: String
}

struct HabitAccount: Codable {
    var username: String
    var password: String
    var displayName: String
    var xp: Int
    var level: Int
    var habits: [Habit]
    var schedules: [Schedule]
}
