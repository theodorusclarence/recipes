// Overflow fade for SwiftUI (recipes/overflow-fade.md). macOS 15+, iOS 18+; older systems show
// no fade. Put it on the ScrollView:
//
//     ScrollView { … }
//         .scrollBounceBehavior(.basedOnSize)
//         .edgeFade()                  // .edgeFade(edges: .bottom) for one edge (rule 2)
//         .id(selectedTab)             // rule 6: swapped content starts fresh
import SwiftUI

extension View {
    /// Fades an edge only while there is more to scroll past it.
    /// - Parameters:
    ///   - edges: the edges that may fade. Leave out an edge that meets a divider (rule 2).
    ///   - band: how tall the faded band is, in points.
    ///   - travel: how far you scroll before an edge is fully faded.
    ///   - scrollerWidth: a strip on the trailing side left unmasked, so the scroll bar never fades
    ///     (rule 4). Match it to the content's trailing padding; 0 on iOS.
    func edgeFade(edges: VerticalEdge.Set = .all, band: CGFloat = 40, travel: CGFloat = 24, scrollerWidth: CGFloat = 10) -> some View {
        modifier(EdgeFade(edges: edges, band: band, travel: travel, scrollerWidth: scrollerWidth))
    }
}

/// A mask, never a painted overlay (rule 1): the surface behind the list shows through.
private struct EdgeFade: ViewModifier {
    let edges: VerticalEdge.Set
    let band: CGFloat
    let travel: CGFloat
    let scrollerWidth: CGFloat
    @State private var hidden = Hidden()

    private struct Hidden: Equatable {
        var above: CGFloat = 0
        var below: CGFloat = 0
    }

    func body(content: Content) -> some View {
        if #available(macOS 15.0, iOS 18.0, *) {
            content
                .onScrollGeometryChange(for: Hidden.self) { geometry in
                    Hidden(above: geometry.visibleRect.minY,
                           below: geometry.contentSize.height - geometry.visibleRect.maxY)
                } action: { _, value in
                    hidden = value
                }
                .mask { mask }
        } else {
            content
        }
    }

    private var mask: some View {
        HStack(spacing: 0) {
            VStack(spacing: 0) {
                LinearGradient(colors: [.black.opacity(1 - strength(.top, hidden.above)), .black], startPoint: .top, endPoint: .bottom)
                    .frame(height: band)
                Rectangle()
                LinearGradient(colors: [.black, .black.opacity(1 - strength(.bottom, hidden.below))], startPoint: .top, endPoint: .bottom)
                    .frame(height: band)
            }
            Rectangle().frame(width: scrollerWidth)
        }
    }

    /// 0 at the end of the scroll, 1 once `travel` points are hidden past the edge.
    private func strength(_ edge: VerticalEdge.Set, _ hiddenPoints: CGFloat) -> Double {
        guard edges.contains(edge) else { return 0 }
        return min(max(hiddenPoints, 0) / travel, 1)
    }
}
