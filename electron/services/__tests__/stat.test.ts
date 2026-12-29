import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { statTarget } from '../stat'

let dir = ''

async function writeFileAt(path: string, content = 'x'): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content)
}

/** Windows 上用 junction（无需管理员权限），其它平台用目录符号链接 */
async function linkDirectory(target: string, link: string): Promise<void> {
  await symlink(target, link, process.platform === 'win32' ? 'junction' : 'dir')
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'xtools-stat-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }).catch(() => undefined)
})

describe('statTarget 统计', () => {
  it('递归统计目录的文件数与字节数', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'a.txt'), 'abc')
    await writeFileAt(join(root, 'sub', 'b.txt'), 'abcd')
    await writeFileAt(join(root, 'sub', 'deep', 'c.log'), 'a')

    const result = await statTarget(root)

    expect(result).toEqual({ path: root, fileCount: 3, totalBytes: 8 })
  })

  it('传入跳过后缀时剔除对应文件，无后缀文件照常计入', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'a.txt'), 'abc')
    await writeFileAt(join(root, 'b.log'), 'bb')
    await writeFileAt(join(root, 'LICENSE'), 'l')

    const result = await statTarget(root, ['log'])

    expect(result.fileCount).toBe(2)
    expect(result.totalBytes).toBe(4)
  })

  it('不跟随符号链接 / junction，只统计链接自身', async () => {
    const target = join(dir, 'target')
    await writeFileAt(join(target, 'keep.txt'), 'keep')
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'a.txt'), 'a')
    await linkDirectory(target, join(root, 'link'))

    const result = await statTarget(root)

    // a.txt + 链接自身
    expect(result.fileCount).toBe(2)
  })

  it('单个文件目标只统计自身', async () => {
    const file = join(dir, 'single.txt')
    await writeFileAt(file, 'hello')

    const result = await statTarget(file)

    expect(result).toEqual({ path: file, fileCount: 1, totalBytes: 5 })
  })

  it('路径不存在时返回 0', async () => {
    const missing = join(dir, 'missing')

    const result = await statTarget(missing)

    expect(result).toEqual({ path: missing, fileCount: 0, totalBytes: 0 })
  })

  it('大量小文件也能完整统计（覆盖并发 lstat 分批）', async () => {
    const root = join(dir, 'many')
    const total = 300
    for (let i = 0; i < total; i += 1) {
      await writeFileAt(join(root, `sub-${i % 10}`, `file-${i}.txt`), 'x')
    }

    const result = await statTarget(root)

    expect(result.fileCount).toBe(total)
    expect(result.totalBytes).toBe(total)
  })
})
