import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Runs before each test file: photos written by tests go to a throwaway folder.
process.env.STORAGE_DIR = mkdtempSync(path.join(os.tmpdir(), 'mts-test-'))
