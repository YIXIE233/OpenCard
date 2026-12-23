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
  template: ['文件名模板', 'File name template'], variables: ['可用变量', 'Variables'],
  bleed: ['出血', 'Bleed'], documentDefault: ['使用文档默认值', 'Document default'],
  bleedDefault: ['留空使用文档出血设置', 'Empty uses each document bleed'],
  quality: ['质量', 'Quality'], qualityHint: ['JPEG 质量（1–100）', 'JPEG quality (1-100)'],
  facesBoth: ['正反面', 'Both faces (front + back)'],
  noBleed: ['物体出血固定为 0 mm。', 'Bleed is forced to 0 mm for objects.'],
  imposed: ['300 DPI（拼版 PDF）', '300 DPI (imposed PDF)'],
  autoGap: ['铺满时忽略间距', 'Distributed placement ignores gaps'], autoHint: ['0 = 自动', '0 = automatic'],
  auto: ['自动', 'Auto'], top: ['顶部', 'Top'], center: ['居中', 'Center'], bottom: ['底部', 'Bottom'],
  lt: ['左上', 'Top left'], ct: ['上中', 'Top center'], rt: ['右上', 'Top right'],
  lc: ['左中', 'Middle left'], cc: ['居中', 'Center'], rc: ['右中', 'Middle right'],
  lb: ['左下', 'Bottom left'], cb: ['下中', 'Bottom center'], rb: ['右下', 'Bottom right'],
  regionHint: ['例如 {{page}} / {{pages}}', 'Page overlay text, e.g. {{page}} / {{pages}}'],
};

export function exportLabel(id: keyof typeof labels) {
  const key = 'projectExport.studio.' + id;
  const translated = t(key);
  return translated !== key ? translated : labels[id][getLocale().startsWith('zh') ? 0 : 1];
}

export const msg = (key: string) => t('projectExport.' + key);
