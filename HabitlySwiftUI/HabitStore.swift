import Foundation

@MainActor
final class HabitStore: ObservableObject {
    @Published var account: HabitAccount?
    @Published var isShowingAuth = true
    @Published var authError = ""

    private let accountsKey = "habitly.swift.accounts"
    private let sessionKey = "habitly.swift.session"
    private var accounts: [String: HabitAccount] = [:]
    private let calendar = Calendar.current

    init() {
        loadAccounts()
        if let username = UserDefaults.standard.string(forKey: sessionKey) {
            account = accounts[username]
            isShowingAuth = account == nil
        }
    }

    func signIn(username: String, password: String) {
        let key = normalized(username)
        guard let saved = accounts[key], saved.password == password else {
            authError = "使用者 ID 或密碼錯誤。"
            return
        }
        account = saved
        isShowingAuth = false
        UserDefaults.standard.set(key, forKey: sessionKey)
    }

    func register(username: String, password: String, displayName: String) {
        let key = normalized(username)
        guard key.count >= 1, password.count >= 6, !displayName.isEmpty else {
            authError = "請填寫暱稱，ID 並使用至少 6 個字元的密碼。"
            return
        }
        guard accounts[key] == nil else {
            authError = "這個使用者 ID 已經被使用。"
            return
        }
        let newAccount = HabitAccount(username: key, password: password, displayName: displayName,
                                      xp: 0, level: 0, habits: [], schedules: [])
        accounts[key] = newAccount
        account = newAccount
        isShowingAuth = false
        UserDefaults.standard.set(key, forKey: sessionKey)
        save()
    }

    func signOut() {
        save()
        account = nil
        isShowingAuth = true
        UserDefaults.standard.removeObject(forKey: sessionKey)
    }

    func addHabit(name: String, frequency: Frequency, startTime: Date?, endTime: Date?) {
        guard var account else { return }
        let xp = startTime == nil || endTime == nil ? 100 : max(0, Int(endTime!.timeIntervalSince(startTime!) / 3600 * 30))
        let habit = Habit(id: UUID(), name: name, frequency: frequency, startTime: startTime, endTime: endTime, xp: xp, logs: [])
        account.habits.append(habit)
        if case .custom = frequency {
        } else {
            for offset in 0..<90 {
                let date = calendar.startOfDay(for: Date().addingTimeInterval(Double(offset) * 86400))
                if matches(frequency, date: date) {
                    account.schedules.append(Schedule(id: UUID(), date: date, habitID: habit.id, note: ""))
                }
            }
        }
        self.account = account
        save()
    }

    func complete(habitID: UUID, on date: Date = Date()) {
        guard var account, let index = account.habits.firstIndex(where: { $0.id == habitID }) else { return }
        let key = dayKey(date)
        guard !account.habits[index].logs.contains(key) else { return }
        account.habits[index].logs.insert(key)
        account.xp += account.habits[index].xp
        while account.xp >= (account.level + 1) * 1000 {
            account.level += 1
        }
        self.account = account
        save()
    }

    func addSchedule(date: Date, habitID: UUID, note: String) {
        addSchedules(date: date, habitIDs: [habitID], note: note)
    }

    func addSchedules(date: Date, habitIDs: Set<UUID>, note: String) {
        guard var account else { return }
        let day = calendar.startOfDay(for: date)
        let existingHabitIDs = Set(account.schedules
            .filter { calendar.isDate($0.date, inSameDayAs: day) }
            .map(\.habitID))
        let newSchedules = habitIDs
            .subtracting(existingHabitIDs)
            .map { Schedule(id: UUID(), date: day, habitID: $0, note: note) }
        account.schedules.append(contentsOf: newSchedules)
        self.account = account
        save()
    }

    func deleteSchedule(_ id: UUID) {
        guard var account else { return }
        account.schedules.removeAll { $0.id == id }
        self.account = account
        save()
    }

    func todayHabits() -> [Habit] {
        guard let account else { return [] }
        let ids = Set(account.schedules.filter { calendar.isDateInToday($0.date) }.map(\.habitID))
        return account.habits.filter { ids.contains($0.id) }
    }

    func completionRateThisWeek() -> Int {
        guard let account else { return 0 }
        let schedules = account.schedules.filter { calendar.isDate($0.date, equalTo: Date(), toGranularity: .weekOfYear) }
        guard !schedules.isEmpty else { return 0 }
        let completed = schedules.filter { schedule in
            account.habits.first(where: { $0.id == schedule.habitID })?.logs.contains(dayKey(schedule.date)) == true
        }.count
        return Int(Double(completed) / Double(schedules.count) * 100)
    }

    func dayKey(_ date: Date) -> String {
        ISO8601DateFormatter().string(from: calendar.startOfDay(for: date))
    }

    private func matches(_ frequency: Frequency, date: Date) -> Bool {
        switch frequency {
        case .daily: return true
        case .weekly(let days): return days.contains(calendar.component(.weekday, from: date) - 1)
        case .custom: return false
        }
    }

    private func normalized(_ username: String) -> String {
        username.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "@", with: "").lowercased()
    }

    private func loadAccounts() {
        guard let data = UserDefaults.standard.data(forKey: accountsKey),
              let decoded = try? JSONDecoder().decode([String: HabitAccount].self, from: data) else { return }
        accounts = decoded
    }

    private func save() {
        guard let account else { return }
        accounts[account.username] = account
        guard let data = try? JSONEncoder().encode(accounts) else { return }
        UserDefaults.standard.set(data, forKey: accountsKey)
    }
}
