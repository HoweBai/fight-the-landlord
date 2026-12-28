/** T4 大厅新中式接线：战绩/设置入口、退出确认、设置/协议弹层、day 舞台、动效 import、档位滚动。 */
import { describe, expect, it } from 'vitest';
import { collectSourceFiles, stripComments } from './helpers/source-scan';

const src = stripComments(
  collectSourceFiles().find((f) => f.path === 'src/pages/lobby/lobby.vue')!.content,
);

describe('大厅雅致新中式接线', () => {
  it('顶栏战绩/设置入口 + 退出二次确认 + 设置/协议弹层', () => {
    expect(src).toContain('src="/static/ui/icon-history.png"');
    expect(src).toContain('src="/static/ui/icon-settings.png"');
    expect(src).toContain('lobby__history');
    expect(src).toContain('lobby__settings');
    expect(src).toMatch(/@click="signOutConfirm = true"/);
    expect(src).toContain('<SettingsDialog');
    expect(src).toContain('<GameConfirmDialog');
    expect(src).toContain('<LegalDocumentDialog');
    expect(src).toContain('openHistoryPage');
    expect(src).toContain("uni.navigateTo({ url: '/pages/history/history' })");
  });

  it('day 舞台、动效 import、纸纹、档位滚动兜底', () => {
    expect(src).toContain('<LandscapeStage tone="day">');
    expect(src).toContain('@import "../../styles/animations.scss"');
    expect(src).toContain('$ftl-art-paper-texture');
    expect(src).toMatch(/\.lobby__level-list\s*\{[^}]*overflow-y:\s*auto/);
  });
});
