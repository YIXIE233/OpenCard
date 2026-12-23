import { getLocale, t } from '../../foundation/i18n';

// Feature-local messages not yet in the shared locale. Project overrides
// take precedence, exactly as they do for the rest of projectExport.
const labels = {
  title: ['导出卡牌', 'Export cards'], created: ['配置已创建', 'Profile created'],
  saved: ['配置已保存', 'Profile saved'], deleted: ['配置已删除', 'Profile deleted'],
  loadFailed: ['读取导出配置失败', 'Failed to load export profiles'],
  saveFailed: ['保存导出配置失败', 'Failed to save export profile'],
  deleteFailed: ['删除导出配置失败', 'Failed to delete export profile'],
  cancelFailed: ['取消导出失败', 'Failed to cancel export'],
  cancelJob: ['取消导出', 'Cancel export'], cancelledJob: ['已取消导出', 'Export cancelled'],
  finishedJob: ['导出完成', 'Export complete'], failedJob: ['导出失败', 'Export failed'],
  queued: ['排队中', 'Queued'], rendering: ['渲染中', 'Rendering'], writing: ['写入中', 'Writing'],
  done: ['完成', 'Done'], failed: ['失败', 'Failed'], cancelled: ['已取消', 'Cancelled'],
  cards: ['卡牌', 'Cards'], files: ['文件', 'Files'], pages: ['页数', 'Pages'],
  unavailable: ['无法获取原生导出方案', 'Native plan unavailable'],
};

export function exportLabel(id: keyof typeof labels) {
  const key = 'projectExport.studio.' + id;
  const translated = t(key);
  return translated !== key ? translated : labels[id][getLocale().startsWith('zh') ? 0 : 1];
}
