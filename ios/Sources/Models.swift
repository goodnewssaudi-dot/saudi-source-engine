import Foundation

struct SourcesResponse: Decodable {
    let target: Int?
    let count: Int?
    let sources: [PublisherSource]
    let results: [String: ScanResult]
}

struct PublisherSource: Decodable, Identifiable {
    let id: String
    let name: String
    let website: String
    let domain: String
    let status: String
    let connector: String?
    let verifiedAt: String?
    let lastCheckedAt: String?
    let lastError: String?
}

struct ScanResult: Decodable, Identifiable {
    let id: String
    let name: String
    let website: String
    let status: String
    let connector: String?
    let feed: PublisherFeed?
    let checkedAt: String?
    let note: String?
}

struct PublisherFeed: Decodable {
    let url: String?
    let format: String?
    let items: [FeedItem]
}

struct FeedItem: Decodable, Identifiable {
    let title: String
    let url: String
    let publishedAt: String?

    var id: String { url }
}

struct NewsHeadline: Identifiable {
    let item: FeedItem
    let sourceName: String
    var id: String { item.url }
}
