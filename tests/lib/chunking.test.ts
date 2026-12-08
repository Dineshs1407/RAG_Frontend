import { describe, expect, it } from 'vitest'
import type { TrainingRun } from '../../src/lib/api'
import {
  DEFAULT_CHUNKING_FORM,
  approxChars,
  describeRun,
  isDefaultForm,
  resetForm,
  toTrainInput,
  validateChunkingForm,
  type ChunkingForm,
} from '../../src/lib/chunking'

const hierarchical: ChunkingForm = { ...DEFAULT_CHUNKING_FORM, method: 'hierarchical' }

function run(overrides: Partial<TrainingRun> = {}): TrainingRun {
  return {
    id: 'run-1',
    knowledge_base_id: 'kb-1',
    status: 'succeeded',
    chunking_method: 'fixed',
    chunk_size: 512,
    chunk_overlap: 50,
    vector_store: 'qdrant',
    embedding_model: 'titan',
    qdrant_collection: 'kb_1_run_1',
    doc_count: 2,
    chunk_count: 10,
    error: null,
    started_at: null,
    finished_at: null,
    created_at: '2026-01-15T12:30:00Z',
    ...overrides,
  }
}

describe('chunking form', () => {
  it('uses AWS defaults for hierarchical and 512/50 for fixed and recursive', () => {
    expect(DEFAULT_CHUNKING_FORM).toMatchObject({
      chunkSize: 512,
      chunkOverlap: 50,
      parentTokens: 1500,
      childTokens: 300,
      childOverlapTokens: 60,
    })
  })

  it('validates each method with its own rules', () => {
    expect(validateChunkingForm(DEFAULT_CHUNKING_FORM)).toBeNull()
    expect(validateChunkingForm(hierarchical)).toBeNull()
    expect(validateChunkingForm({ ...DEFAULT_CHUNKING_FORM, chunkOverlap: 512 })).toBe(
      'Chunk overlap must be less than chunk size',
    )
    expect(validateChunkingForm({ ...DEFAULT_CHUNKING_FORM, chunkSize: 10 })).toMatch(
      /between 50 and 20,000/,
    )
    expect(validateChunkingForm({ ...hierarchical, childTokens: 1500 })).toBe(
      'Child chunk size must be less than parent chunk size',
    )
    expect(validateChunkingForm({ ...hierarchical, childOverlapTokens: 300 })).toBe(
      'Child overlap must be less than child chunk size',
    )
    expect(validateChunkingForm({ ...hierarchical, parentTokens: Number.NaN })).toBe(
      'Parent chunk size must be a whole number',
    )
  })

  it('builds the request body for each method', () => {
    expect(toTrainInput({ ...DEFAULT_CHUNKING_FORM, method: 'recursive' })).toEqual({
      chunking_method: 'recursive',
      chunk_size: 512,
      chunk_overlap: 50,
      vector_store: 'qdrant',
      parser: 'layout_ocr',
    })
    expect(toTrainInput({ ...hierarchical, parser: 'smol_docling' })).toEqual({
      chunking_method: 'hierarchical',
      parent_chunk_tokens: 1500,
      child_chunk_tokens: 300,
      child_overlap_tokens: 60,
      vector_store: 'qdrant',
      parser: 'smol_docling',
    })
  })

  it('knows when the selected method is at its defaults and resets it', () => {
    const changed = { ...hierarchical, childTokens: 200 }
    expect(isDefaultForm(hierarchical)).toBe(true)
    expect(isDefaultForm(changed)).toBe(false)
    expect(resetForm(changed)).toEqual(hierarchical)
    expect(isDefaultForm({ ...DEFAULT_CHUNKING_FORM, chunkSize: 600 })).toBe(false)
  })

  it('handles semantic chunking in words and a split percentile', () => {
    const semantic: ChunkingForm = { ...DEFAULT_CHUNKING_FORM, method: 'semantic' }
    expect(semantic).toMatchObject({ maxWords: 350, percentile: 90 })
    expect(validateChunkingForm(semantic)).toBeNull()
    expect(validateChunkingForm({ ...semantic, maxWords: 3000 })).toMatch(
      /Max words per chunk must be between 50 and 2,000/,
    )
    expect(validateChunkingForm({ ...semantic, percentile: 101 })).toBe(
      'Split percentile must be between 0 and 100',
    )
    expect(toTrainInput(semantic)).toEqual({
      chunking_method: 'semantic',
      chunk_size: 350,
      chunk_overlap: 90,
      vector_store: 'qdrant',
      parser: 'layout_ocr',
    })
    expect(isDefaultForm(semantic)).toBe(true)
    expect(isDefaultForm({ ...semantic, percentile: 80 })).toBe(false)
    expect(resetForm({ ...semantic, maxWords: 100 })).toEqual(semantic)
  })

  it('shows an approximate character count', () => {
    expect(approxChars(1500)).toBe('≈ 6,000 characters')
  })
})

describe('describeRun', () => {
  it('describes fixed and recursive runs', () => {
    expect(describeRun(run())).toBe('10 chunks from 2 docs · fixed (512/50)')
  })

  it('describes semantic runs in words', () => {
    expect(
      describeRun(run({ chunking_method: 'semantic', chunk_size: 350, chunk_overlap: 90 })),
    ).toBe('10 chunks from 2 docs · semantic (max 350 words, percentile 90)')
  })

  it('describes hierarchical runs with parents and children', () => {
    expect(
      describeRun(
        run({
          chunking_method: 'hierarchical',
          chunk_size: null,
          chunk_overlap: null,
          parent_count: 3,
          chunking_config: {
            method: 'hierarchical',
            parent_tokens: 1500,
            child_tokens: 300,
            child_overlap_tokens: 60,
          },
        }),
      ),
    ).toBe('3 parent and 10 child chunks from 2 docs · hierarchical (1500/300/60)')
  })
})
