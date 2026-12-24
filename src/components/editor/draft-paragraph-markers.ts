import { RangeSetBuilder, type Text } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'

import { splitDraftParagraphs } from '../../shared/draft-paragraphs'

function buildParagraphMarkers(doc: Text): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  for (const paragraph of splitDraftParagraphs(doc.toString())) {
    if (paragraph.lineNumber < 1 || paragraph.lineNumber > doc.lines) continue
    const line = doc.line(paragraph.lineNumber)
    builder.add(line.from, line.from, Decoration.line({
      attributes: { 'data-draft-paragraph': String(paragraph.index) },
    }))
  }
  return builder.finish()
}

export const draftParagraphMarkers = ViewPlugin.fromClass(class {
  decorations: DecorationSet

  constructor(view: EditorView) {
    this.decorations = buildParagraphMarkers(view.state.doc)
  }

  update(update: ViewUpdate) {
    if (update.docChanged) this.decorations = buildParagraphMarkers(update.state.doc)
  }
}, {
  decorations: plugin => plugin.decorations,
})
