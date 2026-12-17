import { useRef } from 'react';
import { X } from 'lucide-react';

const paragraphs = {
  zh: [
    '在使用本工具时，请自行遵守中华人民共和国法律法规及使用者所在地的适用法律，不得利用本工具从事任何违法违规活动。使用者应对其输入、生成、上传、传播的全部内容独立承担责任。本工具不参与用户内容的创作、编辑或主动推荐，不对使用者自行生成或上传的内容承担一般性的事前审查义务或内容责任。',
    '在适用法律允许的最大范围内，本工具的作者及维护者不对因使用或无法使用本工具而产生的任何直接或间接损失承担责任，包括但不限于数据丢失、业务中断、第三方索赔、账号或服务受限等。',
    '本工具按“现状”提供，不保证服务的可用性、稳定性、无错误或持续兼容性。',
    '如权利人或有权的第三方认为使用者利用本工具生成或传播的内容侵犯其合法权益，可通过邮件向本工具发出通知，载明具体内容、权利依据及联系方式。本工具在收到符合法律要求的有效通知后，将依法采取删除、屏蔽、断开链接等必要措施。本工具不对通知所涉内容的实质合法性作出预先判断，但保留依据法律法规或主管部门要求进行处置的权利。',
  ],
  en: [
    'When using this tool, you must comply with the laws and regulations of the People’s Republic of China and all applicable laws where you are located. You must not use this tool for unlawful activities. You are solely responsible for all content you enter, generate, upload or distribute. This tool does not create, edit or actively recommend user content. It assumes no general duty to review user-generated or uploaded content in advance and no general liability for that content.',
    'To the fullest extent permitted by applicable law, the authors and maintainers of this tool are not liable for any direct or indirect losses arising from its use or the inability to use it, including data loss, business interruption, third-party claims and restrictions on accounts or services.',
    'This tool is provided “as is”, with no guarantee of availability, stability, error-free operation or continued compatibility.',
    'Rights holders or authorized third parties who believe content generated or distributed through this tool infringes their lawful rights may send a notice by email identifying the content, the basis of their rights and their contact details. Upon receipt of a valid notice that meets legal requirements, we will take necessary measures in accordance with the law, such as removing or blocking content or disabling links. We do not prejudge the lawfulness of the content in question and reserve the right to act as required by law or the competent authorities.',
  ],
};

export default function AboutDisclaimer({ lang }) {
  const panel = useRef(null);
  const pinned = useRef(false);
  const closeButton = useRef(null);
  const english = lang === 'en';
  const title = english ? 'Disclaimer' : '免责说明';

  function trigger(label) {
    return (
      <button type="button" className="disclaimer-trigger" popoverTarget="about-disclaimer" popoverTargetAction="show"
        onPointerEnter={event => {
          if (event.pointerType === 'mouse') panel.current.showPopover();
        }}
        onClick={() => {
          pinned.current = true;
          panel.current.showPopover();
          closeButton.current.focus({ preventScroll: true });
        }}>
        {label}
      </button>
    );
  }

  return (
    <div className="about-disclaimer" onPointerLeave={event => {
      if (event.pointerType === 'mouse' && !pinned.current) panel.current.hidePopover();
    }}>
      <h3>{trigger(title)}</h3>
      <p>{english
        ? <>By using this tool, you confirm that you have read, understood and agreed to this {trigger('disclaimer')} in full. If you disagree, please stop using the tool.</>
        : <>使用本工具即表示您已阅读、理解并同意本{trigger(title)}的全部内容；如不同意，请停止使用。</>}
      </p>
      <section id="about-disclaimer" ref={panel} popover="auto" aria-labelledby="disclaimer-heading"
        onToggle={event => {
          if (event.newState === 'closed') pinned.current = false;
          else panel.current.scrollTop = 0;
        }}>
        <header>
          <h4 id="disclaimer-heading">{title}</h4>
          <button ref={closeButton} type="button" className="icon-button" popoverTarget="about-disclaimer" popoverTargetAction="hide"
            aria-label={english ? 'Close disclaimer' : '关闭免责说明'}><X size={18} /></button>
        </header>
        {paragraphs[english ? 'en' : 'zh'].map(paragraph => <p key={paragraph}>{paragraph}</p>)}
      </section>
    </div>
  );
}
