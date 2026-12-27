import { ChevronDown, ChevronUp, ImagePlus } from 'lucide-react';

export function NodeReferenceInput({ expanded, onUpload, onToggle, image }: {
  expanded: boolean; onUpload: () => void; onToggle: () => void; image: boolean;
}) {
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return <div className="wj-reference-empty">
    {image && <span className="wj-image-heading">图像生成</span>}
    <button type="button" className="wj-reference-add nodrag nopan" onClick={event => {
      event.stopPropagation(); onUpload();
    }}>
      <ImagePlus size={21} strokeWidth={1.7} aria-hidden="true" />
      <span>添加参考图</span>
    </button>
    <button type="button" className="wj-reference-toggle nodrag nopan" aria-expanded={expanded}
      onClick={event => { event.stopPropagation(); onToggle(); }}>
      {expanded ? '收起参数' : '展开参数'}<Chevron size={13} aria-hidden="true" />
    </button>
  </div>;
}
