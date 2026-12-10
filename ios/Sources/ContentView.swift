import SwiftUI

@MainActor
final class DashboardModel: ObservableObject {
    @Published var sources: [PublisherSource] = []
    @Published var results: [String: ScanResult] = [:]
    @Published var isLoading = false
    @Published var errorMessage: String?
    @Published var lastUpdated: Date?

    var headlines: [NewsHeadline] {
        sources.flatMap { source in
            (results[source.id]?.feed?.items ?? []).map {
                NewsHeadline(item: $0, sourceName: source.name)
            }
        }
    }

    var sortedHeadlines: [NewsHeadline] {
        headlines.sorted {
            let lhs = $0.item.publishedAt.flatMap { ISO8601DateFormatter().date(from: $0) } ?? .distantPast
            let rhs = $1.item.publishedAt.flatMap { ISO8601DateFormatter().date(from: $0) } ?? .distantPast
            return lhs > rhs
        }
    }

    var verifiedCount: Int {
        results.values.filter { $0.status == "verified" }.count
    }

    func refresh() async {
        guard !isLoading else { return }
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }

        do {
            let response = try await APIClient.shared.fetchSources()
            sources = response.sources
            results = response.results
            lastUpdated = Date()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

struct ContentView: View {
    @StateObject private var model = DashboardModel()

    private let background = Color(red: 8/255.0, green: 12/255.0, blue: 18/255.0)
    private let panel = Color(red: 17/255.0, green: 25/255.0, blue: 36/255.0)
    private let gold = Color(red: 225/255.0, green: 196/255.0, blue: 137/255.0)

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 20) {
                    header
                    summary
                    if let error = model.errorMessage {
                        errorCard(error)
                    }
                    newsSection
                    sourcesSection
                }
                .padding(.horizontal, 18)
                .padding(.top, 14)
                .padding(.bottom, 36)
            }
            .background(background.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
            .refreshable { await model.refresh() }
            .task { await model.refresh() }
        }
        .tint(gold)
        .environment(\.layoutDirection, .rightToLeft)
    }

    private var header: some View {
        HStack(spacing: 12) {
            ZStack {
                Circle()
                    .stroke(gold.opacity(0.65), lineWidth: 1)
                    .frame(width: 48, height: 48)
                Image(systemName: "globe.americas.fill")
                    .font(.system(size: 22))
                    .foregroundStyle(gold)
            }
            VStack(alignment: .leading, spacing: 3) {
                Text("SAUDI SOURCE ENGINE")
                    .font(.system(size: 10, weight: .semibold, design: .rounded))
                    .tracking(1.5)
                    .foregroundStyle(gold.opacity(0.8))
                Text("مركز الرصد")
                    .font(.system(size: 23, weight: .semibold))
                    .foregroundStyle(.white)
            }
            Spacer()
            Button {
                Task { await model.refresh() }
            } label: {
                Image(systemName: "arrow.clockwise")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(gold)
                    .frame(width: 42, height: 42)
                    .background(panel, in: Circle())
            }
            .disabled(model.isLoading)
            .accessibilityLabel("تحديث البيانات")
        }
    }

    private var summary: some View {
        HStack(spacing: 10) {
            metric(title: "المصادر", value: model.sources.isEmpty ? "—" : "\(model.sources.count)", symbol: "dot.radiowaves.left.and.right")
            metric(title: "مصادر موثّقة", value: "\(model.verifiedCount)", symbol: "checkmark.seal")
            metric(title: "الأخبار", value: "\(model.headlines.count)", symbol: "newspaper")
        }
    }

    private func metric(title: String, value: String, symbol: String) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Image(systemName: symbol)
                .font(.system(size: 15))
                .foregroundStyle(gold)
            Text(value)
                .font(.system(size: 25, weight: .semibold, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(.white)
            Text(title)
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(.white.opacity(0.58))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(panel, in: RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(.white.opacity(0.06), lineWidth: 1))
    }

    private var newsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            sectionTitle("آخر الأخبار", subtitle: "آخر ما التقطته المصادر")
            if model.isLoading && model.sources.isEmpty {
                ProgressView("جارٍ الاتصال بالسحابة")
                    .tint(gold)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 35)
            } else if model.sortedHeadlines.isEmpty {
                emptyState("لا توجد أخبار محفوظة حاليًا", symbol: "newspaper")
            } else {
                VStack(spacing: 0) {
                    ForEach(0..<min(model.sortedHeadlines.count, 40), id: \.self) { index in
                        let headline = model.sortedHeadlines[index]
                        Link(destination: URL(string: headline.item.url) ?? URL(string: "https://saudi-source-engine.vercel.app")!) {
                            HStack(alignment: .top, spacing: 12) {
                                Text(String(format: "%02d", index + 1))
                                    .font(.system(size: 11, weight: .medium, design: .rounded))
                                    .foregroundStyle(gold)
                                    .frame(width: 25, alignment: .leading)
                                VStack(alignment: .leading, spacing: 7) {
                                    Text(headline.item.title)
                                        .font(.system(size: 14, weight: .medium))
                                        .foregroundStyle(.white)
                                        .multilineTextAlignment(.leading)
                                        .lineLimit(3)
                                    Text(headline.sourceName)
                                        .font(.system(size: 11))
                                        .foregroundStyle(.white.opacity(0.48))
                                }
                                Spacer(minLength: 0)
                                Image(systemName: "arrow.up.right")
                                    .font(.system(size: 11, weight: .semibold))
                                    .foregroundStyle(gold.opacity(0.75))
                            }
                            .padding(.vertical, 14)
                            .contentShape(Rectangle())
                        }
                        if index < min(model.sortedHeadlines.count, 40) - 1 {
                            Divider().overlay(.white.opacity(0.07))
                        }
                    }
                }
                .padding(.horizontal, 14)
                .background(panel, in: RoundedRectangle(cornerRadius: 16))
            }
        }
    }

    private var sourcesSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            sectionTitle("دليل المصادر", subtitle: "\(model.sources.count) مصدرًا في قاعدة البيانات")
            if model.sources.isEmpty {
                emptyState("لم تصل قائمة المصادر بعد", symbol: "dot.radiowaves.left.and.right")
            } else {
                VStack(spacing: 0) {
                    ForEach(model.sources) { source in
                        HStack(spacing: 10) {
                            Circle()
                                .fill(source.status == "verified" ? Color.green : Color.white.opacity(0.25))
                                .frame(width: 7, height: 7)
                            VStack(alignment: .leading, spacing: 4) {
                                Text(source.name)
                                    .font(.system(size: 13, weight: .medium))
                                    .foregroundStyle(.white)
                                Text(source.domain)
                                    .font(.system(size: 10))
                                    .foregroundStyle(.white.opacity(0.45))
                            }
                            Spacer()
                            Text(source.status == "verified" ? "موثّق" : "قيد الرصد")
                                .font(.system(size: 10, weight: .medium))
                                .foregroundStyle(source.status == "verified" ? .green : .white.opacity(0.5))
                        }
                        .padding(.vertical, 12)
                        if source.id != model.sources.last?.id {
                            Divider().overlay(.white.opacity(0.07))
                        }
                    }
                }
                .padding(.horizontal, 14)
                .background(panel, in: RoundedRectangle(cornerRadius: 16))
            }
        }
    }

    private func sectionTitle(_ title: String, subtitle: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(.white)
            Text(subtitle)
                .font(.system(size: 11))
                .foregroundStyle(.white.opacity(0.45))
        }
    }

    private func emptyState(_ title: String, symbol: String) -> some View {
        VStack(spacing: 10) {
            Image(systemName: symbol)
                .font(.system(size: 25))
                .foregroundStyle(gold.opacity(0.7))
            Text(title)
                .font(.system(size: 12))
                .foregroundStyle(.white.opacity(0.55))
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 30)
        .background(panel, in: RoundedRectangle(cornerRadius: 16))
    }

    private func errorCard(_ message: String) -> some View {
        HStack(spacing: 9) {
            Image(systemName: "wifi.exclamationmark")
                .foregroundStyle(.orange)
            Text(message)
                .font(.system(size: 12))
                .foregroundStyle(.white.opacity(0.8))
            Spacer(minLength: 0)
        }
        .padding(13)
        .background(Color.orange.opacity(0.1), in: RoundedRectangle(cornerRadius: 12))
    }
}
