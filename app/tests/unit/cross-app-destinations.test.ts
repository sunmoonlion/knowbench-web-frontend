import { describe, expect, it } from 'vitest'

import { destinations } from '@/lib/cross-app/destinations'

describe('where knowbench takes people', () => {
  it('registers formal-first KnowLab studio/methods, KnowMart catalog/formal, KnowService and KnowBase without demand text', () => {
    expect(destinations).not.toHaveProperty(['knowmart.demands'])
    expect(destinations).toEqual({
      'knowservice.usage': {
        target: 'knowservice',
        segments: ['dashboard'],
        params: ['section', 'currency', 'usage_ref'],
      },
      'knowservice.center': { target: 'knowservice', segments: ['dashboard'], params: ['section'] },
      'knowbase.library': {
        target: 'knowbase',
        segments: ['library'],
        params: ['material', 'version_no', 'category', 'organization_work'],
      },
      'knowlab.studio': { target: 'knowlab', segments: ['studio'], params: ['method_kind'] },
      'knowlab.methods': {
        target: 'knowlab',
        segments: ['methods'],
        params: ['method_id', 'version'],
      },
      'knowlab.studioDraft': {
        target: 'knowlab',
        segments: ['studio', ':method'],
        params: ['version', 'program', 'bound', 'candidate', 'draft_revision', 'frozen'],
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
  })
})
