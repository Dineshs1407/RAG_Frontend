import type { ChunkingMethod, DocumentParser, TrainInput, TrainingRun } from './api'

export const PARSERS: { value: DocumentParser; label: string; hint: string }[] = [
  {
    value: 'layout_ocr',
    label: 'Layout and OCR',
    hint: 'Docling finds page regions, reads text with OCR, and describes pictures with SmolVLM.',
  },
  {
    value: 'smol_docling',
    label: 'SmolDocling',
    hint: 'SmolDocling reads each page image, then SmolVLM describes the pictures.',
  },
]

/**
 * Sizes are tokens (tiktoken cl100k_base on the backend), except semantic
 * chunking, which caps chunks in words. Used only for hints.
 */
export const APPROX_CHARS_PER_TOKEN = 4

export const CHUNKING_METHODS: { value: ChunkingMethod; label: string; hint: string }[] = [
  {
    value: 'fixed',
    label: 'fixed',
    hint: 'Cuts text every N tokens with an overlap. Each chunk is embedded and sent to the model as-is.',
  },
  {
    value: 'recursive',
    label: 'recursive',
    hint: 'Splits on paragraphs, then lines, sentences and words until chunks fit, then merges them up to N tokens.',
  },
  {
    value: 'semantic',
    label: 'semantic',
    hint: 'Splits where neighboring sentences change topic, up to a maximum number of words per chunk.',
  },
  {
    value: 'hierarchical',
    label: 'hierarchical',
    hint: 'Parents follow the document’s sections and may span pages. Small child chunks are searched; the parent around each match is sent to the model.',
  },
]

export type ChunkingForm = {
  method: ChunkingMethod
  parser: DocumentParser
  chunkSize: number
  chunkOverlap: number
  parentTokens: number
  childTokens: number
  childOverlapTokens: number
  maxWords: number
  percentile: number
}

// Fixed, recursive and semantic defaults match the backend; hierarchical
// defaults match the AWS Bedrock Knowledge Bases console.
export const DEFAULT_CHUNKING_FORM: ChunkingForm = {
  method: 'fixed',
  parser: 'layout_ocr',
  chunkSize: 512,
  chunkOverlap: 50,
  parentTokens: 1500,
  childTokens: 300,
  childOverlapTokens: 60,
  maxWords: 350,
  percentile: 90,
}

/** True when the fields of the selected method are at their defaults. */
export function isDefaultForm(form: ChunkingForm): boolean {
  const d = DEFAULT_CHUNKING_FORM
  if (form.parser !== d.parser) return false
  if (form.method === 'hierarchical') {
    return (
      form.parentTokens === d.parentTokens &&
      form.childTokens === d.childTokens &&
      form.childOverlapTokens === d.childOverlapTokens
    )
  }
  if (form.method === 'semantic') {
    return form.maxWords === d.maxWords && form.percentile === d.percentile
  }
  return form.chunkSize === d.chunkSize && form.chunkOverlap === d.chunkOverlap
}

/** The form with the selected method's fields set back to their defaults. */
export function resetForm(form: ChunkingForm): ChunkingForm {
  return { ...DEFAULT_CHUNKING_FORM, method: form.method }
}

// Must match RetrainRequest in the backend.
export const LIMITS = {
  chunkSize: { min: 50, max: 20000 },
  chunkOverlap: { min: 0, max: 5000 },
  parentTokens: { min: 200, max: 5000 },
  childTokens: { min: 50, max: 2000 },
  childOverlapTokens: { min: 0, max: 1000 },
  maxWords: { min: 50, max: 2000 },
  percentile: { min: 0, max: 100 },
} as const

export function approxChars(tokens: number): string {
  return `≈ ${(tokens * APPROX_CHARS_PER_TOKEN).toLocaleString('en-US')} characters`
}

function inRange(name: string, value: number, limit: { min: number; max: number }): string | null {
  if (!Number.isInteger(value)) return `${name} must be a whole number`
  if (value < limit.min || value > limit.max) {
    return `${name} must be between ${limit.min.toLocaleString('en-US')} and ${limit.max.toLocaleString('en-US')}`
  }
  return null
}

/** Returns an error message, or null when the form is valid. */
export function validateChunkingForm(form: ChunkingForm): string | null {
  if (form.method === 'hierarchical') {
    return (
      inRange('Parent chunk size', form.parentTokens, LIMITS.parentTokens) ??
      inRange('Child chunk size', form.childTokens, LIMITS.childTokens) ??
      inRange('Child overlap', form.childOverlapTokens, LIMITS.childOverlapTokens) ??
      (form.childTokens >= form.parentTokens
        ? 'Child chunk size must be less than parent chunk size'
        : null) ??
      (form.childOverlapTokens >= form.childTokens
        ? 'Child overlap must be less than child chunk size'
        : null)
    )
  }
  if (form.method === 'semantic') {
    return (
      inRange('Max words per chunk', form.maxWords, LIMITS.maxWords) ??
      inRange('Split percentile', form.percentile, LIMITS.percentile)
    )
  }
  return (
    inRange('Chunk size', form.chunkSize, LIMITS.chunkSize) ??
    inRange('Chunk overlap', form.chunkOverlap, LIMITS.chunkOverlap) ??
    (form.chunkOverlap >= form.chunkSize ? 'Chunk overlap must be less than chunk size' : null)
  )
}

export function toTrainInput(form: ChunkingForm): TrainInput {
  if (form.method === 'hierarchical') {
    return {
      chunking_method: 'hierarchical',
      parent_chunk_tokens: form.parentTokens,
      child_chunk_tokens: form.childTokens,
      child_overlap_tokens: form.childOverlapTokens,
      vector_store: 'qdrant',
      parser: form.parser,
    }
  }
  if (form.method === 'semantic') {
    // The backend reuses chunk_size for max words and chunk_overlap for the percentile.
    return {
      chunking_method: 'semantic',
      chunk_size: form.maxWords,
      chunk_overlap: form.percentile,
      vector_store: 'qdrant',
      parser: form.parser,
    }
  }
  return {
    chunking_method: form.method,
    chunk_size: form.chunkSize,
    chunk_overlap: form.chunkOverlap,
    vector_store: 'qdrant',
    parser: form.parser,
  }
}

/** Counts and settings of a finished run, e.g. "3 chunks from 1 docs · fixed (512/50)". */
export function describeChunkingSettings(run: TrainingRun): string {
  const config = run.chunking_config
  if (run.chunking_method === 'hierarchical') {
    const settings = config
      ? `${config.parent_tokens}/${config.child_tokens}/${config.child_overlap_tokens}`
      : 'custom'
    return `hierarchical (${settings})`
  }
  if (run.chunking_method === 'semantic') {
    return `semantic (max ${run.chunk_size} words, percentile ${run.chunk_overlap})`
  }
  return `${run.chunking_method} (${run.chunk_size}/${run.chunk_overlap})`
}

export function describeRun(run: TrainingRun): string {
  const docs = `${run.doc_count} docs`
  if (run.chunking_method === 'hierarchical') {
    return `${run.parent_count ?? 0} parent and ${run.chunk_count} child chunks from ${docs} · ${describeChunkingSettings(run)}`
  }
  if (run.chunking_method === 'semantic') {
    return `${run.chunk_count} chunks from ${docs} · ${describeChunkingSettings(run)}`
  }
  return `${run.chunk_count} chunks from ${docs} · ${describeChunkingSettings(run)}`
}
