import { turnModelsSchema } from '@/contracts/turn-models'
import { previewSample } from '../preview-sample'

export const defaultTurnModels = turnModelsSchema.parse(
  previewSample('full', /^\/api\/workbench\/turn-models$/),
)
