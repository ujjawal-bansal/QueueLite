import assert from 'node:assert/strict'
import test from 'node:test'
import { publicClinic } from '../src/lib/publicClinic.js'

test('only the production site with the same-origin API starts with a directory entry', () => {
  const site = 'https://queuelite.vercel.app'
  assert.equal(publicClinic(site, '').slug, 'dev-eye-care')
  assert.equal(publicClinic('https://queuelite-preview.vercel.app', ''), null)
  assert.equal(publicClinic('http://localhost:5173', ''), null)
  assert.equal(publicClinic(site, undefined), null)
  assert.equal(publicClinic(site, 'https://other.example'), null)
})
