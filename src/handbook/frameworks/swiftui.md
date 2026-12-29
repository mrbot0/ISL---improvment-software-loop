---
title: SwiftUI
about: SwiftUI with state owned by one place, stable identity, work tied to the life of the view, and care for the minimum version of the system.
language: swift
uses: import SwiftUI, SwiftUI, some View, @main struct, WindowGroup, NavigationStack, @StateObject, @Observable, SwiftData
checked: 2026-12
versions: iOS 27 and Xcode 27 (September 2026), iOS 26 before. Read IPHONEOS_DEPLOYMENT_TARGET: @Observable and SwiftData need iOS 17, NavigationStack iOS 16, the glass effects iOS 26.
---
A view is a value that is thrown away and made again at every change; what lasts is the state that the system keeps for it, tied to its place in the tree.
Faults come from state with two owners, from an identity that changes, and from work done inside `body`.

## State and who owns it
kind: idiom
when: @State, @Binding, @Observable, @Bindable, @StateObject, @ObservedObject, ObservableObject, @Published, @Environment, @EnvironmentObject, @AppStorage, objectWillChange
- One owner for each datum. `@State private var` for what belongs to the view, `let` for what it only shows, `@Binding` for what it changes in others.
- From iOS 17: `@Observable final class`, kept with `@State` by the view that creates it, passed as a plain property, `@Bindable` where a `$` is needed, `@Environment(Model.self)` for what serves everywhere. A view is redrawn only for the properties it reads.
- Before iOS 17: `ObservableObject` with `@Published`; `@StateObject` in the view that creates it, `@ObservedObject` in those that receive it. `@ObservedObject var model = Model()` makes a new one at every redraw. Do not mix the two systems in one class.
- `@State` starts from the first value and then ignores what the parent passes: `init(name:)` that writes `_name = State(initialValue: name)` does not follow the changes. Use a `let`, or `.id(order.id)` to start again.
- With Xcode 27 `@State` is a macro: a default value together with an assignment in `init` no longer compiles. Remove the default. An `@Observable` object in `@State` is now created once and not at each `init` of the view.
- What can be computed is not saved in `@State`: two copies end up different.
- `@AppStorage` is `UserDefaults`: small preferences, never tokens.

## Identity and lists
kind: pitfalls
when: ForEach, List, .id(, Identifiable, AnyView, UUID(), .indices, id: \.self, LazyVStack, transition, matchedGeometryEffect
- `ForEach(items.indices, id: \.self)` and `let id = UUID()` as a computed property change identity: state, animations and focus pass to another row. The `id` is the one of the datum, always the same.
- `if` and `else` with two views similar to each other are two views: the state starts again. To change only the look, one view with a different value: `.opacity(open ? 1 : 0)`.
- A modifier `if(condition) { … }` written as an extension does the same damage, and takes the focus from a field while one is writing.
- `AnyView` hides the type and makes the comparison harder: `@ViewBuilder`, or a `struct`.
- `ForEach(0..<n)` is for a constant number: with one that changes it needs `id:`.
- Two rows with the same `id` appear once, or twice the same, with only a warning in the console.

## Work and cancellation
kind: concurrency
when: .task, onAppear, Task {, onChange, onReceive, @MainActor, refreshable, scenePhase, searchable, Task.sleep, DispatchQueue.main, isolated
- `.task { await model.load() }`, not `onAppear { Task { … } }`: it is cancelled when the view goes away. `.task(id: query)` starts again when the value changes: with a `Task.sleep` of 300 ms at the top it is also the delay of a search field.
- `onAppear` can run more than once (going back, tabs, lists): what must be done once checks whether it was done.
- `body` is computed often and must have no effects: no call, no writing of state, no `DateFormatter()` or sorting of thousands of elements.
- `CancellationError` and `URLError.cancelled` are not shown to people as an error.
- `View` is `@MainActor`: heavy work called from there stays on the main thread, `Task { }` included. A function marked `@concurrent` (Swift 6.2+), or one of an actor.
- `onChange(of: value) { old, new in }` (iOS 17+); the form with one parameter is deprecated. If it is used to keep two states equal, remove one of the two.
- Saving that must be finished belongs to the model, not to a `.task` that dies with the view.

## Navigation and presentation
kind: web
when: NavigationStack, NavigationView, NavigationLink, navigationDestination, sheet, fullScreenCover, alert, TabView, NavigationSplitView, toolbar, onOpenURL, dismiss, isPresented
- `NavigationStack(path: $path)` with `navigationDestination(for: Order.self)`, put outside `List` and `LazyVStack`. `NavigationView` is deprecated.
- Pass the identifier in the path and load there: the path can then be saved, and opened from a link.
- `sheet(item: $selected)`, not `isPresented` together with an optional: with two states the sheet opens empty the first time.
- One `sheet` for each point of the tree; for several, an `enum` that is `Identifiable`.
- What is in `sheet` is another tree: it receives the environment, but an `environmentObject` that is missing stops the program.
- `onOpenURL` receives requests from outside: check and then navigate, do not carry out.
- Tabs from iOS 18: `Tab("Orders", systemImage: "tray") { … }`.

## Speed
kind: performance
when: LazyVStack, LazyVGrid, ScrollView, List, GeometryReader, Self._printChanges, Instruments, AsyncImage, drawingGroup, Equatable, EquatableView, animation(
- Look for what changes before changing anything: `let _ = Self._printChanges()` in `body` (only in debug), and the SwiftUI instrument in a release build on a real device.
- Small views as separate `struct`, not as computed properties: only a `struct` can be skipped when its values are the same.
- Pass a row only what it shows, not the whole model. A closure made in `body` counts as different each time.
- `VStack` in a `ScrollView` builds everything: `LazyVStack` or `List` above some dozens.
- `GeometryReader` takes all the space and makes the layout again: `containerRelativeFrame`, `onGeometryChange`, `Layout`.
- `.animation(.spring, value: open)`: the form without `value` is deprecated and animates everything.
- `AsyncImage` before iOS 27 downloads again at each appearance: in long lists a cache, and images reduced to the size shown.
- Values that change at each frame, such as the position of the scroll, do not go in an object that many views read.

## SwiftData
kind: data
when: @Model, @Query, ModelContext, ModelContainer, modelContainer, @ModelActor, @Relationship, FetchDescriptor, VersionedSchema, SchemaMigrationPlan, #Predicate, NSManagedObjectContext, @FetchRequest
- Objects marked `@Model` and the `ModelContext` do not pass from one actor to another: pass `persistentModelID` and read again there. Large work in an actor `@ModelActor`.
- A `VersionedSchema` from the first published version, and a `SchemaMigrationPlan`: a change that cannot be made by itself prevents the application from starting.
- `@Relationship(deleteRule: .cascade, inverse: \Line.order)`: by default the children remain, without a parent.
- `#Predicate` accepts few operations: what it does not know compiles and fails while running. Test it with real data.
- With CloudKit every property has a default or is optional, and there is no `@Attribute(.unique)`.
- `@Query` lives only in views. For logic to be tested, a `FetchDescriptor` in a class.
- Tests with `ModelConfiguration(isStoredInMemoryOnly: true)`.

## For everybody, and tests
kind: testing
when: accessibilityLabel, accessibilityIdentifier, #Preview, XCUIApplication, dynamicTypeSize, LocalizedStringKey, Text(, String(localized:, .xcstrings, foregroundColor, colorScheme, XCUITest
- A button with only an image: `Button("Delete", systemImage: "trash", action: delete)`, with `.labelStyle(.iconOnly)`. `onTapGesture` on a text is not a button for VoiceOver.
- Fonts with a style, `.font(.body)`, not a fixed size; `@ScaledMetric` for spaces. Look at the largest size and at the dark scheme in `#Preview`.
- `Text("Save")` looks the text up in the translations; `Text(name)` with a variable does not. `Text(verbatim:)` where no translation is wanted. Elsewhere `String(localized: "Save")`.
- Colours with a meaning, `.foregroundStyle(.secondary)`; `foregroundColor` and `cornerRadius` are deprecated.
- The logic is in the model and is tested without views, with Swift Testing. For the paths that count, few tests with `XCUIApplication`, found by `accessibilityIdentifier` and awaited with `waitForExistence(timeout:)`.
- A preview that needs the network does not work: sample data, passed from outside.

## Old and new systems
kind: versions
when: #available, @available, IPHONEOS_DEPLOYMENT_TARGET, glassEffect, UIViewRepresentable, UIHostingController, PreviewProvider, tabItem, UIDesignRequiresCompatibility, introspect
- Before using something: from which iOS is it? `if #available(iOS 26, *)` inside a modifier of your own, in one place, with the old look for the others.
- Built with the SDK of iOS 26 or later, bars and controls take the glass look by themselves. Remove your own backgrounds from the bars; `glassEffect()` on few elements that float, inside a `GlassEffectContainer`.
- `UIViewRepresentable`: create in `makeUIView`, bring up to date in `updateUIView`, which runs often; the delegate is the `Coordinator`, and there the parent has to be refreshed.
- Do not look for the UIKit views under the SwiftUI ones: they change with every version.
