import { button, el, field, form } from '../ui.js';

const profiles = [['table', '桌面'], ['screen', '投屏'], ['workbench', '工坊']];
const exhibitForms = ['brief', 'full'];
const formLabels = { brief: '短讲', full: '完整演示' };

function dualTemplate() {
  return {
    title: '', team: '', summary: '',
    forms: { brief: { profile: 'table', minutes: 15 }, full: { profile: 'screen', minutes: 25 } },
    media: [
      { id: 'STORY', kind: 'story', title: '演示说明', body: '填写面向访客的说明', scope: 'candidate', forms: 'both' },
      { id: 'BRIEF', kind: 'results', title: '精简验证结果', body: '短讲公开的精简结论', scope: 'candidate', forms: 'brief' },
      { id: 'CURVE', kind: 'results', title: '完整实验曲线', body: '完整演示公开的详细曲线', scope: 'candidate', forms: 'full' },
      { id: 'NOTE', kind: 'mentor', title: '内部备注', body: '仅供岗位核验，不对外公开', scope: 'private' }
    ]
  };
}

function simpleTemplate() {
  return {
    title: '', team: '', summary: '', profile: 'table', minutes: 12,
    media: [
      { id: 'STORY', kind: 'story', title: '演示说明', body: '填写面向访客的说明', scope: 'candidate' },
      { id: 'RESULT', kind: 'results', title: '实验结果', body: '填写合成演示结果', scope: 'candidate' }
    ]
  };
}

function editor(data, submit, create) {
  const dual = Boolean(data.forms);
  const inputs = create ? [field('id', '展项编号')] : [];
  inputs.push(field('title', '项目名称', data.title),
    field('team', '团队', data.team),
    field('summary', '公开摘要', data.summary));
  if (dual) {
    for (const shape of exhibitForms) {
      const config = data.forms[shape];
      inputs.push(field(shape + 'Profile', formLabels[shape] + '设备条件', config.profile, profiles),
        field(shape + 'Minutes', formLabels[shape] + '演示分钟', config.minutes, undefined, 'number'));
    }
  } else {
    inputs.push(field('profile', '设备条件', data.profile, profiles),
      field('minutes', '演示分钟', data.minutes, undefined, 'number'));
  }
  inputs.push(field('media', '材料 JSON', JSON.stringify(data.media, null, 2), undefined, 'textarea'));
  return form(create ? '提交展项' : '保存材料修订', inputs, values => {
    const draft = { title: values.title, team: values.team, summary: values.summary,
      media: JSON.parse(values.media) };
    if (dual) {
      draft.forms = {
        brief: { profile: values.briefProfile, minutes: Number(values.briefMinutes) },
        full: { profile: values.fullProfile, minutes: Number(values.fullMinutes) }
      };
    } else {
      draft.profile = values.profile;
      draft.minutes = Number(values.minutes);
    }
    return submit(values.id, draft);
  });
}

export function registration(submit) {
  const root = el('div');
  const holder = el('div');
  const switcher = el('div', undefined, 'line');
  let mode = 'dual';
  function mount() {
    const data = mode === 'dual' ? dualTemplate() : simpleTemplate();
    holder.replaceChildren(editor(data, submit, true));
  }
  switcher.append(button('双形态登记', () => { mode = 'dual'; mount(); }),
    button('普通单形态登记', () => { mode = 'simple'; mount(); }));
  root.append(el('h3', '登记展项'),
    el('p', '双形态展项可分别约定短讲与完整演示的设备和时长，材料按形态标注公开范围。', 'hint'),
    switcher, holder);
  mount();
  return root;
}

export async function render(context) {
  const data = await context.get('editor');
  const root = el('div');
  const dual = Boolean(data.data.forms);
  root.append(el('h3', '提交材料'),
    el('p', dual
      ? '双形态修订：未改动的材料保留其披露决定与岗位审阅；正文或分类一旦变化，相关授权和审阅立即失效。'
      : '已预留展位时须先取消预留，之后可修订材料。', 'hint'),
    editor(data.data, (_, draft) => context.submit('revise', data.revision, draft), false));
  return root;
}
