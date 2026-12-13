import SwiftUI

struct RootView: View {
    @EnvironmentObject private var store: HabitStore

    var body: some View {
        Group {
            if store.isShowingAuth { AuthView() } else { MainTabView() }
        }
    }
}

struct AuthView: View {
    @EnvironmentObject private var store: HabitStore
    @State private var registering = false
    @State private var username = ""
    @State private var password = ""
    @State private var displayName = ""

    var body: some View {
        NavigationStack {
            Form {
                Section("Habitly") {
                    if registering { TextField("暱稱", text: $displayName) }
                    TextField("使用者 ID", text: $username).textInputAutocapitalization(.never)
                    SecureField("密碼", text: $password)
                    if !store.authError.isEmpty { Text(store.authError).foregroundStyle(.red) }
                    Button(registering ? "註冊" : "登入") {
                        if registering { store.register(username: username, password: password, displayName: displayName) }
                        else { store.signIn(username: username, password: password) }
                    }
                }
                Section {
                    Button(registering ? "已有帳號？登入" : "還沒有帳號？註冊") {
                        registering.toggle()
                        store.authError = ""
                    }
                }
            }
            .navigationTitle(registering ? "建立帳號" : "登入")
        }
    }
}

struct MainTabView: View {
    var body: some View {
        TabView {
            DashboardView().tabItem { Label("總覽", systemImage: "house") }
            HabitsView().tabItem { Label("我的習慣", systemImage: "checkmark.circle") }
            CalendarView().tabItem { Label("日程表", systemImage: "calendar") }
            SettingsView().tabItem { Label("設定", systemImage: "gear") }
        }
    }
}

struct DashboardView: View {
    @EnvironmentObject private var store: HabitStore

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text("早安，\(store.account?.displayName ?? "")")
                        .font(.largeTitle.bold())
                    Text("本週完成率 \(store.completionRateThisWeek())%")
                    ProgressView(value: Double(store.completionRateThisWeek()), total: 100)
                    Text("Lv.\(store.account?.level ?? 0) · \(store.account?.xp ?? 0) XP")
                }
                Section("今日習慣") {
                    if store.todayHabits().isEmpty {
                        ContentUnavailableView("今天沒有安排習慣", systemImage: "calendar.badge.minus")
                    } else {
                        ForEach(store.todayHabits()) { habit in
                            HabitRow(habit: habit)
                        }
                    }
                }
            }
            .navigationTitle("Habitly")
        }
    }
}

struct HabitRow: View {
    @EnvironmentObject private var store: HabitStore
    let habit: Habit

    var body: some View {
        HStack {
            Image(systemName: habit.logs.contains(store.dayKey(Date())) ? "checkmark.circle.fill" : "circle")
                .foregroundStyle(habit.logs.contains(store.dayKey(Date())) ? .green : .indigo)
                .onTapGesture { store.complete(habitID: habit.id) }
            VStack(alignment: .leading) {
                Text(habit.name).font(.headline)
                Text(habit.isAllDay ? "整天" : "指定時段").foregroundStyle(.secondary)
            }
            Spacer()
            Text("+\(habit.xp) XP").foregroundStyle(.orange)
        }
    }
}

struct HabitsView: View {
    @EnvironmentObject private var store: HabitStore
    @State private var showingAdd = false

    var body: some View {
        NavigationStack {
            List(store.account?.habits ?? []) { habit in
                HabitRow(habit: habit)
            }
            .navigationTitle("我的習慣")
            .toolbar { Button { showingAdd = true } label: { Image(systemName: "plus") } }
            .sheet(isPresented: $showingAdd) { AddHabitView() }
        }
    }
}

struct AddHabitView: View {
    @EnvironmentObject private var store: HabitStore
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var frequency = 0
    @State private var start = Date()
    @State private var end = Date().addingTimeInterval(3600)
    @State private var allDay = false

    var body: some View {
        NavigationStack {
            Form {
                TextField("習慣名稱", text: $name)
                Picker("頻率", selection: $frequency) {
                    Text("每天").tag(0)
                    Text("每週").tag(1)
                    Text("自訂").tag(2)
                }
                Toggle("整天", isOn: $allDay)
                if !allDay {
                    DatePicker("開始時間", selection: $start, displayedComponents: .hourAndMinute)
                    DatePicker("結束時間", selection: $end, displayedComponents: .hourAndMinute)
                }
                Text("獎勵 XP：\(allDay ? 100 : max(0, Int(end.timeIntervalSince(start) / 3600 * 30)))")
            }
            .navigationTitle("新增習慣")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("儲存") {
                        let selected: Frequency = frequency == 0 ? .daily : .custom("自訂")
                        store.addHabit(name: name, frequency: selected, startTime: allDay ? nil : start, endTime: allDay ? nil : end)
                        dismiss()
                    }.disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}

struct CalendarView: View {
    @EnvironmentObject private var store: HabitStore
    @State private var selectedDate = Date()
    @State private var showingAdd = false

    var body: some View {
        NavigationStack {
            List {
                ForEach(store.account?.schedules.filter { Calendar.current.isDate($0.date, inSameDayAs: selectedDate) } ?? []) { schedule in
                    HStack {
                        Text(store.account?.habits.first(where: { $0.id == schedule.habitID })?.name ?? "習慣")
                        Spacer()
                        Button("刪除", role: .destructive) { store.deleteSchedule(schedule.id) }
                    }
                }
            }
            .navigationTitle("日程表")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { DatePicker("", selection: $selectedDate, displayedComponents: .date).labelsHidden() }
                ToolbarItem(placement: .topBarTrailing) { Button { showingAdd = true } label: { Image(systemName: "plus") } }
            }
            .sheet(isPresented: $showingAdd) { AddScheduleView(date: selectedDate) }
        }
    }
}

struct AddScheduleView: View {
    @EnvironmentObject private var store: HabitStore
    @Environment(\.dismiss) private var dismiss
    let date: Date
    @State private var selectedHabitIDs: Set<UUID> = []
    @State private var note = ""

    var body: some View {
        NavigationStack {
            Form {
                Section("選擇習慣（可複選）") {
                    ForEach(store.account?.habits ?? []) { habit in
                        Toggle(isOn: Binding(
                            get: { selectedHabitIDs.contains(habit.id) },
                            set: { isSelected in
                                if isSelected {
                                    selectedHabitIDs.insert(habit.id)
                                } else {
                                    selectedHabitIDs.remove(habit.id)
                                }
                            }
                        )) {
                            Text(habit.name)
                        }
                    }
                }
                TextField("備註", text: $note)
            }
            .navigationTitle("新增日程")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("儲存") {
                        store.addSchedules(date: date, habitIDs: selectedHabitIDs, note: note)
                        dismiss()
                    }.disabled(selectedHabitIDs.isEmpty)
                }
            }
        }
    }
}

struct SettingsView: View {
    @EnvironmentObject private var store: HabitStore

    var body: some View {
        NavigationStack {
            List {
                Text("@\(store.account?.username ?? "")")
                Button("登出", role: .destructive) { store.signOut() }
            }
            .navigationTitle("設定")
        }
    }
}
