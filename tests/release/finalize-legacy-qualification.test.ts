import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const repositoryRoot = path.resolve(process.cwd())
const finalizer = path.join(repositoryRoot, '.release', 'scripts', 'finalize-legacy-qualification.mjs')
const profilePath = path.join(repositoryRoot, '.release', 'release-profile.json')
const profileRaw = readFileSync(profilePath)
const profile = JSON.parse(profileRaw.toString('utf8')) as {
  platforms: { windows: { architectures: string[]; acceptanceReceipts: string[] } }
  releaseAssets: Array<{ name: string; platform: string; role: string }>
}

const version = '9.8.7'
const commit = 'a'.repeat(40)
const temporaryRoots: string[] = []

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

function fixture(overrides: { contractCommit?: string; ledgerArchitecture?: string } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'ai-novel-finalize-qualification-'))
  temporaryRoots.push(root)
  const legacyRoot = path.join(root, 'legacy')
  const outputRoot = path.join(root, 'common')
  const legacyAcceptanceRoot = path.join(legacyRoot, 'qualification', 'acceptance')

  for (const asset of profile.releaseAssets.filter(candidate => candidate.platform === 'windows')) {
    const name = asset.name.replaceAll('{version}', version)
    mkdirSync(legacyRoot, { recursive: true })
    writeFileSync(path.join(legacyRoot, name), Buffer.from(`${asset.role}\n`))
  }

  const originalAcceptance = new Map<string, Buffer>()
  for (const relativePath of profile.platforms.windows.acceptanceReceipts) {
    const name = relativePath.replace(/^acceptance\//u, '')
    const receipt: Record<string, unknown> = {
      schemaVersion: 2,
      accepted: true,
      observations: [`${name} observed`],
      platform: 'windows',
    }
    if (name === 'signing.json') {
      Object.assign(receipt, {
        kind: 'windows-signing',
        status: 'unsigned',
        validationResult: 'NotSigned',
        unsignedDistributionImpact: 'Windows may show an unknown-publisher warning.',
      })
    }
    const destination = path.join(legacyAcceptanceRoot, name)
    writeJson(destination, receipt)
    originalAcceptance.set(relativePath, readFileSync(destination))
  }

  const contract = {
    schemaVersion: 2,
    frozen: {
      commit: overrides.contractCommit ?? commit,
      version,
      profileRawBytesSha256: sha256(profileRaw),
      qualificationEntities: ['windows'],
    },
  }
  const contractFile = path.join(outputRoot, 'release-contract.json')
  writeJson(contractFile, contract)
  const contractRaw = readFileSync(contractFile)
  writeJson(path.join(outputRoot, 'run-ledger.json'), {
    schemaVersion: 2,
    platform: 'windows',
    architecture: overrides.ledgerArchitecture ?? profile.platforms.windows.architectures[0],
    qualifiedCommit: commit,
    contractRawBytesSha256: sha256(contractRaw),
    profileRawBytesSha256: sha256(profileRaw),
    releaseCreated: false,
  })

  return { legacyRoot, outputRoot, contractFile, originalAcceptance }
}

function finalize(
  fixturePaths: ReturnType<typeof fixture>,
  options: { commitOverride?: string; profileOverride?: string } = {},
) {
  return spawnSync(process.execPath, [
    finalizer,
    '--platform', 'windows',
    '--legacy-root', fixturePaths.legacyRoot,
    '--output-root', fixturePaths.outputRoot,
    '--profile', options.profileOverride ?? profilePath,
    '--expected-sha', options.commitOverride ?? commit,
    '--version', version,
  ], {
    cwd: repositoryRoot,
    encoding: 'utf8',
  })
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('finalize legacy Windows qualification', () => {
  it('normalizes receipts, binds the profile and contract, and writes a verifiable bundle manifest', () => {
    const fixturePaths = fixture()
    const result = finalize(fixturePaths)
    expect(result.status, result.stderr || result.error?.message).toBe(0)

    const manifestFile = path.join(fixturePaths.outputRoot, 'manifest.json')
    const manifestRaw = readFileSync(manifestFile)
    const manifest = JSON.parse(manifestRaw.toString('utf8')) as {
      schemaVersion: number
      platform: string
      architecture: string
      gateLevel: string
      releaseCreated: boolean
      commit: string
      contractRawBytesSha256: string
      profileRawBytesSha256: string
      artifacts: Array<{ path: string; role: string; rawBytesSha256: string }>
      evidence: Array<{ path: string; role: string }>
      signing: Record<string, unknown>
    }
    const contractRaw = readFileSync(fixturePaths.contractFile)
    expect(manifest).toMatchObject({
      schemaVersion: 2,
      platform: 'windows',
      architecture: 'x64',
      gateLevel: 'RUNTIME_VERIFIED',
      releaseCreated: false,
      commit,
      contractRawBytesSha256: sha256(contractRaw),
      profileRawBytesSha256: sha256(profileRaw),
    })
    expect(manifest.artifacts.map(asset => asset.path)).toEqual(
      profile.releaseAssets.map(asset => `release-bundle/${asset.name.replaceAll('{version}', version)}`),
    )
    expect(manifest.signing).toEqual({
      status: 'unsigned',
      validationResult: 'NotSigned',
      unsignedDistributionImpact: 'Windows may show an unknown-publisher warning.',
      evidencePath: 'acceptance/signing.json',
    })

    const signingRaw = fixturePaths.originalAcceptance.get('acceptance/signing.json')!
    const normalizedSigning = JSON.parse(readFileSync(
      path.join(fixturePaths.outputRoot, 'acceptance', 'signing.json'),
      'utf8',
    )) as Record<string, unknown>
    expect(normalizedSigning.sourceReceiptRawBytesSha256).toBe(sha256(signingRaw))
    expect(normalizedSigning.sourceClassification).toEqual({})
    expect(manifest.evidence).toContainEqual(expect.objectContaining({
      path: 'acceptance/signing.json',
      role: 'acceptance-evidence',
    }))

    const ledger = JSON.parse(readFileSync(
      path.join(fixturePaths.outputRoot, 'run-ledger.json'),
      'utf8',
    )) as { releaseCreated: boolean; signing: unknown }
    expect(ledger.releaseCreated).toBe(false)
    expect(ledger.signing).toEqual(manifest.signing)

    const checksumPath = path.join(fixturePaths.outputRoot, 'SHA256SUMS.txt')
    const checksumLines = readFileSync(checksumPath, 'utf8').trim().split(/\r?\n/u)
    const expectedPaths = [
      ...manifest.artifacts.map(asset => asset.path),
      ...manifest.evidence.map(entry => entry.path),
      'manifest.json',
    ].sort()
    expect(checksumLines.map(line => line.split('  ')[1])).toEqual(expectedPaths)
    for (const [hash, relativePath] of checksumLines.map(line => line.split('  ') as [string, string])) {
      expect(hash).toBe(sha256(readFileSync(path.join(fixturePaths.outputRoot, relativePath))))
    }
    expect(existsSync(path.join(fixturePaths.outputRoot, 'release-bundle'))).toBe(true)
  })

  it('fails closed when the frozen contract, profile, or expected commit do not match', () => {
    const contractMismatch = fixture({ contractCommit: 'b'.repeat(40) })
    const mismatch = finalize(contractMismatch)
    expect(mismatch.status).not.toBe(0)
    expect(mismatch.stderr).toContain('common contract/input/profile binding mismatch')
    expect(existsSync(path.join(contractMismatch.outputRoot, 'manifest.json'))).toBe(false)

    const ledgerMismatch = fixture({ ledgerArchitecture: 'arm64' })
    const ledgerFailure = finalize(ledgerMismatch)
    expect(ledgerFailure.status).not.toBe(0)
    expect(ledgerFailure.stderr).toContain('common ledger binding mismatch')
    expect(existsSync(path.join(ledgerMismatch.outputRoot, 'manifest.json'))).toBe(false)
  })
})
