/**
 * 开发模式启动 Electron：监听 dist-electron 下的构建产物，主进程代码（tsup --watch）
 * 重建后自动重启 Electron，避免渲染层已是新代码、主进程还是旧进程（例如新增 IPC 通道后
 * 页面调用失败）。
 *
 * 用法：node scripts/dev-electron.mjs
 * 依赖：环境变量 VITE_DEV_SERVER_URL 已设置，且 dist-electron/main.cjs 已存在。
 */
import { spawn } from 'node:child_process'
import { watch, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..')
const mainFile = join(root, 'dist-electron', 'main.cjs')
const preloadFile = join(root, 'dist-electron', 'preload.cjs')

if (!existsSync(mainFile) || !existsSync(preloadFile)) {
  console.error('[dev-electron] dist-electron 构建产物不存在，请先运行 tsup')
  process.exit(1)
}

const electronBin = process.platform === 'win32'
  ? join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
  : join(root, 'node_modules', 'electron', 'dist', 'electron')

let child = null
let restarting = false
/** 正在进行的重启的收尾函数；重启期间再次触发时排队 */
let pendingRestart = false

function start() {
  if (child) return
  child = spawn(electronBin, ['.'], {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
  })
  child.on('exit', (code) => {
    child = null
    // 用户关闭窗口（退出应用）时结束整个开发进程
    if (!restarting) process.exit(code ?? 0)
  })
}

function restart(reason) {
  if (restarting) {
    pendingRestart = true
    return
  }
  restarting = true
  console.log(`[dev-electron] ${reason}，重启 Electron`)
  const previous = child
  child = null
  let finished = false
  const finish = () => {
    if (finished) return
    finished = true
    start()
    restarting = false
    if (pendingRestart) {
      pendingRestart = false
      restart('构建产物再次更新')
    }
  }
  if (previous && !previous.killed) {
    previous.once('exit', finish)
    previous.kill()
    // 某些平台 kill 后 exit 事件延迟，兜底
    setTimeout(() => {
      if (restarting && child === null) finish()
    }, 2000)
  } else {
    finish()
  }
}

// 监听 dist-electron 目录：tsup --watch 重建 main.cjs / preload.cjs 后触发重启
let debounce = null
watch(join(root, 'dist-electron'), { persistent: true }, (_event, filename) => {
  if (!filename) return
  const name = filename.toString()
  if (name !== 'main.cjs' && name !== 'preload.cjs') return
  if (debounce) clearTimeout(debounce)
  debounce = setTimeout(() => {
    if (!restarting) restart(`${name} 已更新`)
  }, 150)
})

process.on('SIGINT', () => {
  restarting = true
  child?.kill()
  process.exit(0)
})

start()
