import SwiftUI

struct ContentView: View {
    private var version: String {
        let info = Bundle.main.infoDictionary
        let version = info?["CFBundleShortVersionString"] as? String ?? "–"
        let build = info?["CFBundleVersion"] as? String ?? "–"
        return "\(version) (\(build))"
    }

    var body: some View {
        VStack(spacing: 8) {
            Text("Starter App").font(.largeTitle.bold())
            Text(version).foregroundStyle(.secondary)
        }
        .padding()
    }
}

#Preview {
    ContentView()
}
