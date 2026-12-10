import Foundation

enum APIError: LocalizedError {
    case invalidResponse
    case server(String)

    var errorDescription: String? {
        switch self {
        case .invalidResponse:
            return "استجابة غير صالحة من الخادم"
        case .server(let message):
            return message
        }
    }
}

final class APIClient {
    static let shared = APIClient()
    private let baseURL = URL(string: "https://saudi-source-engine.vercel.app")!

    private init() {}

    func fetchSources() async throws -> SourcesResponse {
        let url = baseURL.appending(path: "api/sources")
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.timeoutInterval = 25
        request.setValue("application/json", forHTTPHeaderField: "Accept")

        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw APIError.invalidResponse
        }
        guard (200..<300).contains(http.statusCode) else {
            throw APIError.server("تعذر جلب بيانات المصادر (\(http.statusCode))")
        }
        return try JSONDecoder().decode(SourcesResponse.self, from: data)
    }
}
