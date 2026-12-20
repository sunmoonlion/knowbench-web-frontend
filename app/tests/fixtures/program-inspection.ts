import type { Inspection } from '@/lib/workbench/program-inspection'

export const inspected: Inspection = {
  candidate_id: 'b18a9251-c4ec-42d9-91a2-39cfa6fa2101',
  revision: 1,
  digest: 'sha256:' + 'c'.repeat(64),
  status: 'parsed',
  line: null,
  name: null,
  purpose: null,
  description_from: null,
  entrypoint: 'main.py',
  python_version: '3.13',
  version_from: 'platform',
  dependencies: [],
  missing: [],
  inputs: [],
  outputs: [],
  cli: [],
  function: null,
  notices: ['result'],
}
