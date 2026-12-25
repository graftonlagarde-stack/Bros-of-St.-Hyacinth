// A page's big title. Its glow is a still layer of its own behind the letters, drawn once
// and only moved after that: the shine in the letters no longer makes the glow redraw.
const PageTitle = ({ text, accent, style }) => (
  <div className="page-title" data-title={accent ? `${text} ${accent}` : text} style={style}>
    <span className="title-face">{text}{accent && <> <span className="accentText">{accent}</span></>}</span>
  </div>
);
export default PageTitle;
