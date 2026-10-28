import { Icon } from "./ui";

export const Brand = () => (
  <div className="ax-brand">
    <div className="ax-logo">D</div>
    <div><b>DocMind</b><span>Document Intelligence</span></div>
  </div>
);

const FileTypes = ({ title }) => (
  <div className="ax-types">
    <p>{title}</p>
    <div>
      {[["PDF", "#ef4444", "file"], ["Images", "#3b82f6", "image"], ["TIFF", "#8b5cf6", "file"], ["Scanned", "#8b93ad", "file"]].map(([n, c, ic]) => (
        <span key={n}><i style={{ background: c }}>{n === "PDF" ? "PDF" : <Icon name={ic} size={16} />}</i>{n}</span>
      ))}
    </div>
  </div>
);

const Feature = ({ icon, color, title, text, flat }) => (
  <li>
    <i className={flat ? "flat" : ""} style={flat ? undefined : { background: color }}><Icon name={icon} size={20} /></i>
    <div><b>{title}</b><span>{text}</span></div>
  </li>
);

// A stylised app window with the floating chips used by both hero panels.
const Mock = ({ chips }) => (
  <div className="ax-mock" aria-hidden="true">
    <div className="ax-win">
      <div className="ax-side">{[0, 1, 2, 3, 4].map((i) => <u key={i} className={i === 0 ? "on" : ""} />)}</div>
      <div className="ax-doc">
        <h6>Annual Report 2024.pdf</h6>
        {[90, 70, 82, 60, 76, 50].map((w, i) => <u key={i} style={{ width: w + "%" }} />)}
        <div className="ax-hl" />
      </div>
      <div className="ax-ask">
        <div><i><Icon name="insights" size={14} /></i><b>Ask questions about your document</b></div>
        <div className="ax-q">What are the key findings?<i><Icon name="arrow" size={12} /></i></div>
        <u /><u style={{ width: "70%" }} />
        <small>Citations</small>
        <div className="ax-cites"><span>Page 5</span><span>Page 12</span></div>
      </div>
    </div>
    {chips}
  </div>
);

// The exact sign-in artwork (cropped from the approved design), served from /public.
export function SigninHero() {
  return (
    <aside className="ax-hero-in ax-hero-img" aria-hidden="true">
      <img src="/signin-hero.png" alt="" draggable="false" />
    </aside>
  );
}

// The exact sign-up artwork (cropped from the approved design), served from /public.
export function SignupHero() {
  return (
    <aside className="ax-hero-up ax-hero-img" aria-hidden="true">
      <img src="/signup-hero.png" alt="" draggable="false" />
    </aside>
  );
}

// The exact password-recovery artwork (cropped from the approved design), served from /public.
export function RecoveryHero() {
  return (
    <aside className="ax-hero-in ax-hero-img ax-hero-rec" aria-hidden="true">
      <img src="/recovery-hero.png" alt="" draggable="false" />
    </aside>
  );
}
