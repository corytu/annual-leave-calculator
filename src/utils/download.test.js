import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { downloadFile } from './download.js'
import { downloadCsv } from './exportCsv.js'

const bytesOf = async (blob) => {
  const reader = new FileReader()
  const done = new Promise(resolve => { reader.onload = resolve })
  reader.readAsArrayBuffer(blob)
  await done
  return [...new Uint8Array(reader.result)]
}

describe('downloadFile', () => {
  let clicked

  beforeEach(() => {
    clicked = []
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:mock-url'), revokeObjectURL: vi.fn() })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
      clicked.push({ href: this.href, download: this.download })
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('clicks a temporary link to the content, then cleans up', async () => {
    downloadFile('data.json', '{}', 'application/json')
    const blob = URL.createObjectURL.mock.calls[0][0]
    expect(blob.type).toBe('application/json')
    expect(await bytesOf(blob)).toEqual([0x7b, 0x7d]) // no BOM: JSON.parse would reject it
    expect(clicked).toEqual([{ href: 'blob:mock-url', download: 'data.json' }])
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url')
    expect(document.querySelector('a')).toBeNull()
  })

  it('keeps the UTF-8 BOM for CSV only', async () => {
    downloadCsv('data.csv', 'a')
    expect(await bytesOf(URL.createObjectURL.mock.calls[0][0])).toEqual([0xef, 0xbb, 0xbf, 0x61])
  })
})
