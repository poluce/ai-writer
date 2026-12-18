import { ipc } from '../ipc-client'

/** 渲染层判断当前是否运行在 Electron 注入环境中。 */
export function isElectron(): boolean {
  return ipc.isElectron
}

export function setZoomLevel(level: number): void {
  ipc.setZoomLevel(level)
}

export function setZoomFactor(factor: number): void {
  ipc.setZoomFactor(factor)
}

export function getZoomLevel(): number {
  return ipc.getZoomLevel()
}
