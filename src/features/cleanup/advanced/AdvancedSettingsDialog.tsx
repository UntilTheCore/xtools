import type { Settings } from '@shared/settings-ipc'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ListsSection } from './ListsSection'
import { SafetySection } from './SafetySection'

interface AdvancedSettingsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  settings: Settings
  onUpdate: (patch: Partial<Settings>) => void
  onPermanentChange: (next: boolean) => void
}

/** 文件清理高级设置：删除与安全 / 常用列表两个 Tab，改动立即保存。 */
export function AdvancedSettingsDialog({
  open,
  onOpenChange,
  settings,
  onUpdate,
  onPermanentChange,
}: AdvancedSettingsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col gap-4">
        <DialogHeader>
          <DialogTitle>高级设置</DialogTitle>
          <DialogDescription>删除方式、异常阈值、目录过滤与常用列表，改动立即保存。</DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="safety" className="flex min-h-0 flex-1 flex-col gap-3">
          <TabsList aria-label="高级设置分区">
            <TabsTrigger value="safety">删除与安全</TabsTrigger>
            <TabsTrigger value="lists">常用列表</TabsTrigger>
          </TabsList>
          <TabsContent value="safety" className="min-h-0 flex-1 overflow-y-auto pr-1">
            <SafetySection
              settings={settings}
              onUpdate={onUpdate}
              onPermanentChange={onPermanentChange}
            />
          </TabsContent>
          <TabsContent value="lists" className="min-h-0 flex-1 overflow-y-auto pr-1">
            <ListsSection settings={settings} onUpdate={onUpdate} />
          </TabsContent>
        </Tabs>

        <DialogFooter className="mt-0">
          <DialogClose asChild>
            <Button type="button" variant="outline">
              关闭
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
