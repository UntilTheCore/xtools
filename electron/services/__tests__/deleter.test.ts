import { chmod, mkdir, mkdtemp, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { deleteTarget, type DeleteOptions } from '../deleter'

let dir = ''

function options(overrides: Partial<DeleteOptions> = {}): DeleteOptions {
  return { skipExts: [], ...overrides }
}

async function writeFileAt(path: string, content = 'x'): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content)
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

/** Windows 上用 junction（无需管理员权限），其它平台用目录符号链接 */
async function linkDirectory(target: string, link: string): Promise<void> {
  await symlink(target, link, process.platform === 'win32' ? 'junction' : 'dir')
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'xtools-delete-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }).catch(() => undefined)
})

describe('deleteTarget 删除整棵树', () => {
  it('删除目录本身及其全部内容', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'a.js'), 'aaa')
    await writeFileAt(join(root, 'sub', 'b.js'), 'bb')
    await writeFileAt(join(root, 'sub', 'deep', 'c.txt'), 'c')

    const result = await deleteTarget(root, options())

    expect(result.status).toBe('done')
    expect(result.deletedFiles).toBe(3)
    expect(result.skippedFiles).toBe(0)
    expect(result.failedFiles).toBe(0)
    expect(result.freedBytes).toBe(6)
    expect(result.errors).toEqual([])
    expect(await exists(root)).toBe(false)
  })

  it('路径已不存在时返回 done 且计数为 0（幂等，可重试）', async () => {
    const result = await deleteTarget(join(dir, 'not-there'), options())

    expect(result).toEqual({
      path: join(dir, 'not-there'),
      status: 'done',
      deletedFiles: 0,
      skippedFiles: 0,
      failedFiles: 0,
      freedBytes: 0,
      errors: [],
    })
  })
})

describe('deleteTarget 跳过后缀', () => {
  it('保留被跳过的文件及其仍然非空的父目录', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'a.js'), 'a')
    await writeFileAt(join(root, 'b.log'), 'bb')
    await writeFileAt(join(root, 'sub', 'c.js'), 'c')
    await writeFileAt(join(root, 'sub', 'd.log'), 'dd')

    const result = await deleteTarget(root, options({ skipExts: ['log'] }))

    expect(result.status).toBe('done')
    expect(result.deletedFiles).toBe(2)
    expect(result.skippedFiles).toBe(2)
    expect(result.failedFiles).toBe(0)
    expect(result.errors).toEqual([])
    expect(await exists(join(root, 'a.js'))).toBe(false)
    expect(await exists(join(root, 'sub', 'c.js'))).toBe(false)
    expect(await exists(join(root, 'b.log'))).toBe(true)
    expect(await exists(join(root, 'sub', 'd.log'))).toBe(true)
    // 含被跳过文件的目录保留
    expect(await exists(join(root, 'sub'))).toBe(true)
    expect(await exists(root)).toBe(true)
  })

  it('无后缀文件永不跳过', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'LICENSE'), 'licence')
    await writeFileAt(join(root, 'a.log'), 'a')

    const result = await deleteTarget(root, options({ skipExts: ['log', ''] }))

    expect(result.status).toBe('done')
    expect(result.deletedFiles).toBe(1)
    expect(result.skippedFiles).toBe(1)
    expect(await exists(join(root, 'LICENSE'))).toBe(false)
    expect(await exists(join(root, 'a.log'))).toBe(true)
  })

  it('全部文件命中跳过时状态为 skipped', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'a.log'), 'a')
    await writeFileAt(join(root, 'b.log'), 'b')

    const result = await deleteTarget(root, options({ skipExts: ['log'] }))

    expect(result.status).toBe('skipped')
    expect(result.deletedFiles).toBe(0)
    expect(result.skippedFiles).toBe(2)
    expect(result.errors).toEqual([])
    expect(await exists(join(root, 'a.log'))).toBe(true)
    expect(await exists(root)).toBe(true)
  })
})

describe('deleteTarget 只读与链接', () => {
  it('只读文件在清属性重试后被删除', async () => {
    const root = join(dir, 'root')
    const readonly = join(root, 'readonly.txt')
    await writeFileAt(readonly, 'locked')
    await writeFileAt(join(root, 'normal.txt'), 'free')
    await chmod(readonly, 0o444)

    const result = await deleteTarget(root, options())

    expect(result.status).toBe('done')
    expect(result.deletedFiles).toBe(2)
    expect(result.failedFiles).toBe(0)
    expect(result.errors).toEqual([])
    expect(await exists(readonly)).toBe(false)
    expect(await exists(root)).toBe(false)
  })

  it('只删除链接本身，不触碰其目标', async () => {
    const target = join(dir, 'target')
    await writeFileAt(join(target, 'keep.txt'), 'keep')
    const link = join(dir, 'link')
    await linkDirectory(target, link)

    const result = await deleteTarget(link, options())

    expect(result.status).toBe('done')
    expect(result.errors).toEqual([])
    expect(await exists(link)).toBe(false)
    expect(await exists(join(target, 'keep.txt'))).toBe(true)
  })

  it('删除目录内的链接时不影响链接目标', async () => {
    const target = join(dir, 'target')
    await writeFileAt(join(target, 'keep.txt'), 'keep')
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'a.js'), 'a')
    await linkDirectory(target, join(root, 'link'))

    const result = await deleteTarget(root, options())

    expect(result.status).toBe('done')
    expect(result.errors).toEqual([])
    expect(await exists(root)).toBe(false)
    expect(await exists(join(target, 'keep.txt'))).toBe(true)
  })
})

describe('deleteTarget 取消与失败', () => {
  it('取消在文件边界生效，已删除内容不回滚', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'a.txt'), 'a')
    await writeFileAt(join(root, 'b.txt'), 'b')
    await writeFileAt(join(root, 'c.txt'), 'c')

    const signal = { canceled: false }
    let calls = 0
    const result = await deleteTarget(
      root,
      options({
        signal,
        hooks: {
          beforeFile: () => {
            calls += 1
            if (calls === 2) signal.canceled = true
          },
        },
      }),
    )

    expect(result.status).toBe('cancelled')
    expect(result.deletedFiles).toBe(1)
    expect(result.failedFiles).toBe(0)
    expect(result.errors).toEqual([])
    expect((await readdir(root)).length).toBe(2)
    expect(await exists(root)).toBe(true)
  })

  it('单个文件失败不中断整项执行', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'a.txt'), 'a')
    await writeFileAt(join(root, 'locked.txt'), 'l')
    await writeFileAt(join(root, 'c.txt'), 'c')

    const result = await deleteTarget(
      root,
      options({
        hooks: {
          beforeFile: (path) => {
            if (path.endsWith('locked.txt')) throw new Error('文件被占用')
          },
        },
      }),
    )

    expect(result.status).toBe('partial')
    expect(result.deletedFiles).toBe(2)
    expect(result.failedFiles).toBe(1)
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0]).toContain('locked.txt')
    expect(await exists(join(root, 'a.txt'))).toBe(false)
    expect(await exists(join(root, 'c.txt'))).toBe(false)
    expect(await exists(join(root, 'locked.txt'))).toBe(true)
    // 仍含失败文件的目录保留
    expect(await exists(root)).toBe(true)
  })

  it('没有任何文件被删除且存在错误时状态为 failed', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'locked.txt'), 'l')

    const result = await deleteTarget(
      root,
      options({
        hooks: {
          beforeFile: () => {
            throw new Error('文件被占用')
          },
        },
      }),
    )

    expect(result.status).toBe('failed')
    expect(result.deletedFiles).toBe(0)
    expect(result.failedFiles).toBe(1)
    expect(result.errors).toHaveLength(1)
  })

  it('分批让出事件循环并上报进度', async () => {
    const root = join(dir, 'root')
    const total = 5
    for (let i = 0; i < total; i += 1) {
      await writeFileAt(join(root, `file-${i}.txt`), 'x')
    }

    const progress: number[] = []
    const result = await deleteTarget(
      root,
      options({
        batchSize: 2,
        onProgress: (event) => progress.push(event.processedFiles),
      }),
    )

    expect(result.status).toBe('done')
    expect(result.deletedFiles).toBe(total)
    expect(progress).toEqual([1, 2, 3, 4, 5])
  })
})
