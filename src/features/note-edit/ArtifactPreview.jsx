import { ExternalLink } from 'lucide-react';
import { useToast } from '../../dumb/Toasts';
import { call } from '../../entities/workspace/storage';
import { useRead } from '../../entities/workspace/useRead';

function Thumbnail({ id }) {
  const { value } = useRead('getImage', id);
  return value
    ? <img src={value} alt="" className="aspect-[768/464] w-24 shrink-0 rounded border border-base-300 bg-base-200 object-cover" />
    : <span className="aspect-[768/464] w-24 shrink-0 rounded border border-base-300 bg-base-200" />;
}

// An artifact's thumbnail and a button that opens its primary URL in the browser.
export function ArtifactPreview({ name, thumbnail, primaryUrl }) {
  const { toast } = useToast();
  if (!thumbnail && !primaryUrl) return null;
  const open = () => call('openUrl', primaryUrl).catch((error) => toast(error.message, { error: true }));
  return <span className="flex shrink-0 items-center gap-1">
    {thumbnail && (primaryUrl
      ? <button type="button" className="cursor-pointer" aria-label={`Open ${name}`} title={primaryUrl} onClick={open}>
        <Thumbnail id={thumbnail.id} />
      </button>
      : <Thumbnail id={thumbnail.id} />)}
    {primaryUrl && <button type="button" className="btn btn-ghost btn-square btn-sm" aria-label={`Open ${name} in the browser`}
      title={primaryUrl} onClick={open}><ExternalLink size={16} /></button>}
  </span>;
}
