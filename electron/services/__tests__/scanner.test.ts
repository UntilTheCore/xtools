import { lstat, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { scanPaths, type ScanOptions } from '../scanner'

let dir = ''

function baseOptions(overrides: Partial<ScanOptions> = {}): ScanOptions {
  return {
    maxCount: 500,
    maxSizeBytes: 20 * 1024 ** 3,
    maxDepth: 12,
    systemDirs: [],
    ...overrides,
  }
}

async function writeFileAt(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content)
}

/** Windows 上用 junction（无需管理员权限），其它平台用目录符号链接 */
async function linkDirectory(target: string, link: string): Promise<void> {
  await symlink(target, link, process.platform === 'win32' ? 'junction' : 'dir')
}

/**
 * 一次性环境探测：当前环境能否真正解析重解析点（junction / 符号链接）。
 *
 * 部分受限环境（例如命令沙箱）会让 Windows 重解析点上的 `lstat` / `realpath` / `readdir`
 * 一律返回 ENOENT，此时扫描器无法通过 realpath 判定越界，只能回退到字面路径。
 * 探测失败时跳过唯一依赖 realpath 的用例，其余用例不受影响（它们只依赖 Dirent 类型）。
 */
async function probeReparsePoints(): Promise<boolean> {
  const probeDir = await mkdtemp(join(tmpdir(), 'xtools-probe-'))
  try {
    const target = join(probeDir, 'target')
    await mkdir(target, { recursive: true })
    await writeFile(join(target, 'file.txt'), 'probe')
    const link = join(probeDir, 'link')
    await linkDirectory(target, link)
    const stats = await lstat(link)
    await realpath(link)
    return stats.isSymbolicLink()
  } catch {
    return false
  } finally {
    await rm(probeDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }).catch(
      () => undefined,
    )
  }
}

const reparsePointsResolvable = await probeReparsePoints()

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'xtools-scan-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }).catch(() => undefined)
})

describe('scanPaths 统计', () => {
  it('统计文件数、目录数、字节数并按文件数排序后缀', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'a.txt'), 'abc')
    await writeFileAt(join(root, 'b.TXT'), 'abcde')
    await writeFileAt(join(root, 'c.log'), 'a')
    await writeFileAt(join(root, 'noext'), 'ab')
    await writeFileAt(join(root, 'sub', 'd.txt'), 'abcd')
    await writeFileAt(join(root, 'sub', 'sub2', 'e.js'), 'abcdef')

    const outcome = await scanPaths([root], baseOptions())

    expect(outcome.roots).toHaveLength(1)
    const summary = outcome.roots[0]!
    expect(summary.path).toBe(root)
    expect(summary.type).toBe('directory')
    expect(summary.exists).toBe(true)
    expect(summary.fileCount).toBe(6)
    expect(summary.dirCount).toBe(3)
    expect(summary.totalBytes).toBe(21)
    expect(summary.error).toBeUndefined()
    expect(outcome.matches).toEqual([])
    expect(outcome.setAbnormalReasons).toEqual([])
    expect(outcome.scope.fileCount).toBe(6)
    expect(outcome.scope.dirCount).toBe(3)
    expect(outcome.scope.totalBytes).toBe(21)
    // 无后缀文件不作为可跳过后缀列出；同数量按字母升序
    expect(outcome.scope.extensions).toEqual([
      { ext: 'txt', count: 3 },
      { ext: 'js', count: 1 },
      { ext: 'log', count: 1 },
    ])
  })

  it('单个文件根与不存在的路径', async () => {
    const file = join(dir, 'single.txt')
    await writeFileAt(file, 'hello')

    const outcome = await scanPaths([file, join(dir, 'missing')], baseOptions())

    expect(outcome.roots[0]).toMatchObject({
      path: file,
      type: 'file',
      exists: true,
      fileCount: 1,
      dirCount: 0,
      totalBytes: 5,
    })
    expect(outcome.roots[1]).toMatchObject({ exists: false, fileCount: 0, totalBytes: 0 })
    expect(outcome.roots[1]!.error).toBeTruthy()
    expect(outcome.scope.extensions).toEqual([{ ext: 'txt', count: 1 }])
  })

  it('collectExtensions 为 false 时跳过后缀统计', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'a.txt'), 'a')
    await writeFileAt(join(root, 'sub', 'b.log'), 'b')

    const outcome = await scanPaths([root], baseOptions({ collectExtensions: false }))

    expect(outcome.scope.fileCount).toBe(2)
    expect(outcome.scope.extensions).toEqual([])
  })
})

describe('scanPaths 符号链接', () => {
  it('不跟随指向外部目录的链接：外部文件不计入，链接被标记', async () => {
    const outside = join(dir, 'outside')
    const root = join(dir, 'root')
    await writeFileAt(join(outside, 'secret.txt'), 'secret-secret')
    await writeFileAt(join(root, 'keep.txt'), 'keep')
    await linkDirectory(outside, join(root, 'link'))

    const plain = await scanPaths([root], baseOptions())
    // keep.txt + 链接本身；outside/secret.txt 不计入
    expect(plain.roots[0]!.fileCount).toBe(2)
    expect(plain.roots[0]!.dirCount).toBe(1)
    expect(plain.scope.extensions).toEqual([{ ext: 'txt', count: 1 }])

    const matched = await scanPaths([root], baseOptions({ dirName: 'link' }))
    expect(matched.matches).toHaveLength(1)
    const match = matched.matches[0]!
    expect(match.isSymlink).toBe(true)
    expect(match.fileCount).toBe(0)
    expect(match.totalBytes).toBe(0)
    expect(match.abnormalReasons).toContain('symlink')
    expect(matched.scope.fileCount).toBe(0)
  })
})

describe('scanPaths 目录名匹配', () => {
  it('不区分大小写匹配，命中后不进入目录内部继续搜索或统计', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'node_modules', 'inner', 'node_modules', 'deep.txt'), 'deep')
    await writeFileAt(join(root, 'sub', 'NODE_MODULES', 'x.js'), 'x')
    const seen: number[] = []

    const outcome = await scanPaths(
      [root],
      baseOptions({
        dirName: 'node_modules',
        onProgress: (scannedDirs) => seen.push(scannedDirs),
      }),
    )

    expect(outcome.matches.map((match) => match.path).sort()).toEqual(
      [join(root, 'node_modules'), join(root, 'sub', 'NODE_MODULES')].sort(),
    )
    // 只搜索 root 和 sub；命中的两个 node_modules 都作为叶子节点处理。
    expect(Math.max(...seen)).toBe(2)
    expect(outcome.matches).toHaveLength(2)
    for (const match of outcome.matches) {
      expect(match.isRootItself).toBe(false)
      expect(match.abnormalReasons).toEqual([])
      expect(match.fileCount).toBe(0)
      expect(match.totalBytes).toBe(0)
    }
    expect(outcome.scope.fileCount).toBe(0)
    expect(outcome.scope.extensions).toEqual([])
  })

  it('根目录本身匹配时直接纳入目标，不读取其内容', async () => {
    const root = join(dir, 'node_modules')
    await writeFileAt(join(root, 'pkg', 'index.js'), 'index')
    const seen: number[] = []

    const outcome = await scanPaths(
      [root],
      baseOptions({
        dirName: 'node_modules',
        onProgress: (scannedDirs) => seen.push(scannedDirs),
      }),
    )

    expect(outcome.matches).toHaveLength(1)
    const match = outcome.matches[0]!
    expect(match.path).toBe(root)
    expect(match.isRootItself).toBe(true)
    expect(match.depth).toBe(0)
    expect(match.abnormalReasons).toEqual([])
    expect(match.fileCount).toBe(0)
    expect(match.totalBytes).toBe(0)
    expect(Math.max(...seen)).toBe(0)
  })

  it('目录名无匹配时返回空匹配列表', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'a.txt'), 'a')

    const outcome = await scanPaths([root], baseOptions({ dirName: 'node_modules' }))

    expect(outcome.matches).toEqual([])
    expect(outcome.setAbnormalReasons).toEqual([])
    expect(outcome.scope.fileCount).toBe(0)
  })

  it('dirNames 多个名称按并集匹配（不区分大小写），命中后不进入内部', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'node_modules', 'a.js'), 'a')
    await writeFileAt(join(root, 'sub', 'DIST', 'b.js'), 'b')
    await writeFileAt(join(root, 'deep', 'nested', 'node_modules', 'c.js'), 'c')
    await writeFileAt(join(root, 'sub', 'keep', 'd.txt'), 'd')

    const outcome = await scanPaths([root], baseOptions({ dirNames: ['node_modules', 'dist'] }))

    expect(outcome.matches.map((match) => match.path).sort()).toEqual(
      [
        join(root, 'node_modules'),
        join(root, 'deep', 'nested', 'node_modules'),
        join(root, 'sub', 'DIST'),
      ].sort(),
    )
    for (const match of outcome.matches) {
      expect(match.fileCount).toBe(0)
      expect(match.totalBytes).toBe(0)
    }
  })

  it('dirNames 为空时回退到 dirName 单值', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'node_modules', 'a.js'), 'a')
    await writeFileAt(join(root, 'dist', 'b.js'), 'b')

    const outcome = await scanPaths([root], baseOptions({ dirName: 'dist', dirNames: [] }))

    expect(outcome.matches.map((match) => match.path)).toEqual([join(root, 'dist')])
  })

  it('dirNames 优先于 dirName', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'node_modules', 'a.js'), 'a')
    await writeFileAt(join(root, 'dist', 'b.js'), 'b')

    const outcome = await scanPaths(
      [root],
      baseOptions({ dirName: 'dist', dirNames: ['node_modules'] }),
    )

    expect(outcome.matches.map((match) => match.path)).toEqual([join(root, 'node_modules')])
  })

  it('dirNames 的 shallow 与排除目录规则与单值一致', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'dist', 'nested', 'node_modules', 'a.js'), 'a')
    await writeFileAt(join(root, 'sub', 'dist', 'b.js'), 'b')
    await writeFileAt(join(root, 'node_modules', 'c.js'), 'c')

    const outcome = await scanPaths(
      [root],
      baseOptions({ dirNames: ['node_modules', 'dist'], shallow: true, excludeDirNames: ['sub'] }),
    )

    expect(outcome.matches.map((match) => match.path).sort()).toEqual(
      [join(root, 'dist'), join(root, 'node_modules')].sort(),
    )
  })
})

describe('scanPaths 目录过滤与深度扫描', () => {
  it('排除目录不参与搜索，也不计入根目录统计', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'keep.txt'), 'keep')
    await writeFileAt(join(root, 'app', 'dist', 'a.js'), 'a')
    await writeFileAt(join(root, 'node_modules', 'pkg', 'dist', 'b.js'), 'b')
    await writeFileAt(join(root, '.git', 'dist', 'c.js'), 'c')

    const outcome = await scanPaths(
      [root],
      baseOptions({ dirName: 'dist', excludeDirNames: ['node_modules', '.GIT'] }),
    )

    expect(outcome.matches.map((match) => match.path)).toEqual([join(root, 'app', 'dist')])
    // 只统计搜索经过的非目标内容；命中目录内部不进入。
    expect(outcome.roots[0]!.fileCount).toBe(1)
  })

  it('目录本身命中 dirName 时排除不生效（匹配优先）', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'node_modules', 'a.js'), 'a')

    const outcome = await scanPaths(
      [root],
      baseOptions({ dirName: 'node_modules', excludeDirNames: ['node_modules'] }),
    )

    expect(outcome.matches).toHaveLength(1)
    expect(outcome.matches[0]!.path).toBe(join(root, 'node_modules'))
    expect(outcome.matches[0]!.fileCount).toBe(0)
  })

  it('未设置 dirName 时排除配置不生效', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'keep.txt'), 'k')
    await writeFileAt(join(root, 'node_modules', 'a.js'), 'a')

    const outcome = await scanPaths([root], baseOptions({ excludeDirNames: ['node_modules'] }))

    expect(outcome.roots[0]!.fileCount).toBe(2)
    expect(outcome.scope.fileCount).toBe(2)
  })

  it('shallow 只匹配第一层目录，命中目录内部不扫描', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'dist', 'nested', 'a.js'), 'a')
    await writeFileAt(join(root, 'sub', 'dist', 'b.js'), 'b')
    const seen: number[] = []

    const outcome = await scanPaths(
      [root],
      baseOptions({
        dirName: 'dist',
        shallow: true,
        onProgress: (scannedDirs) => seen.push(scannedDirs),
      }),
    )

    expect(outcome.matches.map((match) => match.path)).toEqual([join(root, 'dist')])
    expect(outcome.matches[0]!.fileCount).toBe(0)
    expect(outcome.roots[0]!.fileCount).toBe(0)
    expect(Math.max(...seen)).toBe(1)
  })

  it('未设置 dirName 时 shallow 不生效', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'a', 'b.txt'), 'b')

    const outcome = await scanPaths([root], baseOptions({ shallow: true }))

    expect(outcome.roots[0]!.fileCount).toBe(1)
  })
})

describe('scanPaths 异常路径判定', () => {
  // 依赖 fs.realpath 解析 junction；在无法解析重解析点的环境（沙箱）下跳过，避免误报失败
  it.skipIf(!reparsePointsResolvable)('链接指向根目录之外时标记 outside-root', async () => {
    const outside = join(dir, 'outside')
    const root = join(dir, 'root')
    await writeFileAt(join(outside, 'node_modules', 'secret.txt'), 'secret')
    await mkdir(root, { recursive: true })
    await linkDirectory(join(outside, 'node_modules'), join(root, 'node_modules'))

    const outcome = await scanPaths([root], baseOptions({ dirName: 'node_modules' }))

    expect(outcome.matches).toHaveLength(1)
    const reasons = outcome.matches[0]!.abnormalReasons
    expect(reasons).toContain('symlink')
    expect(reasons).toContain('outside-root')
  })

  it('命中注入的系统敏感目录时标记 system-dir', async () => {
    const sysRoot = join(dir, 'sysroot')
    const root = join(sysRoot, 'proj')
    await writeFileAt(join(root, 'node_modules', 'a.js'), 'a')

    const outcome = await scanPaths(
      [root],
      baseOptions({ dirName: 'node_modules', systemDirs: [sysRoot] }),
    )

    expect(outcome.matches[0]!.abnormalReasons).toContain('system-dir')
  })

  it('目录深度超过阈值时标记 depth-limit', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'a', 'b', 'node_modules', 'x.js'), 'x')

    const outcome = await scanPaths([root], baseOptions({ dirName: 'node_modules', maxDepth: 1 }))

    const match = outcome.matches[0]!
    expect(match.depth).toBe(3)
    expect(match.abnormalReasons).toContain('depth-limit')
  })

  it('命中目录不进入内部，因此不预判体积超限', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'node_modules', 'big.bin'), 'x'.repeat(100))

    const outcome = await scanPaths(
      [root],
      baseOptions({ dirName: 'node_modules', maxSizeBytes: 10 }),
    )

    expect(outcome.matches[0]!.totalBytes).toBe(0)
    expect(outcome.matches[0]!.abnormalReasons).not.toContain('size-limit')
  })

  it('匹配数量超过阈值时在集合级标记 count-limit', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'a', 'node_modules', 'x.js'), 'x')
    await writeFileAt(join(root, 'b', 'node_modules', 'y.js'), 'y')

    const outcome = await scanPaths([root], baseOptions({ dirName: 'node_modules', maxCount: 1 }))

    expect(outcome.matches).toHaveLength(2)
    expect(outcome.setAbnormalReasons).toEqual(['count-limit'])
    // 集合级原因不会污染单条匹配
    expect(outcome.matches.every((match) => !match.abnormalReasons.includes('count-limit'))).toBe(
      true,
    )
  })
})

describe('scanPaths 取消', () => {
  it('在目录边界取消后返回已收集到的部分结果', async () => {
    const root = join(dir, 'root')
    await writeFileAt(join(root, 'node_modules', 'a.txt'), 'a')
    await writeFileAt(join(root, 'sub', 'node_modules', 'b.txt'), 'b')

    const signal = { canceled: false }
    const seen: number[] = []
    const outcome = await scanPaths(
      [root],
      baseOptions({
        dirName: 'node_modules',
        signal,
        onProgress: (scannedDirs) => {
          seen.push(scannedDirs)
          if (scannedDirs >= 1) signal.canceled = true
        },
      }),
    )

    // 只完成了根目录的 readdir：直接子目录的匹配已登记，但尚未进入其内部
    expect(outcome.matches).toHaveLength(1)
    expect(outcome.matches[0]!.path).toBe(join(root, 'node_modules'))
    expect(outcome.roots[0]!.fileCount).toBe(0)
    expect(Math.max(...seen)).toBe(1)
  })
})
