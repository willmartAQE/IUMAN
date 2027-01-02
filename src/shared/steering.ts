export type SteeringInclusion = 'always' | 'fileMatch' | 'manual'

export interface SteeringDocument {
  id: string
  title: string
  inclusion: SteeringInclusion
  fileMatch: string[]
  content: string
  updatedAt: number
}

export interface SteeringSummary {
  id: string
  title: string
  inclusion: SteeringInclusion
  fileMatch: string[]
  updatedAt: number
  contentPreview: string
}

export interface SteeringContextResult {
  content: string
  included: Array<{ id: string; reason: string }>
}
