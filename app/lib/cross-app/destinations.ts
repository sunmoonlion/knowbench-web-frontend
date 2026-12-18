import { defineDestinations } from '@/lib/cross-app/links'

// knowbench 会把用户带去的页面，都登记在这里（PRD/apps/README.md 4.1）。
export const destinations = defineDestinations({
  'knowservice.usage': {
    target: 'knowservice',
    segments: ['dashboard'],
    params: ['section', 'currency', 'usage_ref'],
  },
  'knowservice.center': { target: 'knowservice', segments: ['dashboard'], params: ['section'] },
  'knowbase.library': { target: 'knowbase', segments: ['library'] },

  'knowlab.studio': { target: 'knowlab', segments: ['studio'] },
  'knowlab.studioNew': {
    target: 'knowlab',
    segments: ['studio'],
    params: [
      'archetype',
      'method_kind',
      'source_kind',
      'source_id',
      'source_version',
      'source_name',
      'handoff_task',
    ],
  },
  'knowlab.methods': {
    target: 'knowlab',
    segments: ['methods'],
    params: ['method_id', 'version'],
  },
  'knowlab.studioDraft': {
    target: 'knowlab',
    segments: ['studio', ':method'],
    params: ['version'],
  },
  'knowmart.shop': { target: 'knowmart', segments: ['shop'] },
  'knowmart.knowbots': { target: 'knowmart', segments: ['knowbots'] },
  'knowmart.formalDetail': {
    target: 'knowmart',
    segments: ['knowbots', 'formal', ':listing_id'],
  },
  'knowbase.upload': {
    target: 'knowbase',
    segments: ['upload'],
    params: ['doc_type', 'subject', 'period_start', 'period_end', 'disclosed_on', 'edition'],
  },
})

export type DestinationKey = keyof typeof destinations
