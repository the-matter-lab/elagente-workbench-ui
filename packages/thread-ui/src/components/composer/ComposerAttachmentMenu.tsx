import { translate, useI18n } from '../../i18n';
import { ComposerMenuSurface } from './ComposerMenuSurface';
import { InputGroupButton } from '../graph-ui/InputGroup';
import { PlusIcon } from './composerPresentation';
import { FileText, ImageIcon, Paperclip } from 'lucide-react';
import { useThemeFeature } from '../themeHooks';

export function ComposerAttachmentMenu({
  open,
  canPickPhoto = true,
  canPickFile = true,
  iconButtonClassName,
  menuClassName,
  menuItemClassName,
  onToggle,
  onPickPhoto,
  onPickFile,
}: {
  open: boolean;
  canPickPhoto?: boolean;
  canPickFile?: boolean;
  iconButtonClassName: string;
  menuClassName: string;
  menuItemClassName: string;
  onToggle: () => void;
  onPickPhoto: () => void;
  onPickFile: () => void;
}) {
  useI18n();
  // Rich menus: a paperclip trigger and icon rows.
  const rich = useThemeFeature('composer.richMenus');
  const attachmentAvailable = canPickPhoto || canPickFile;
  return (
    <div className="relative">
      <InputGroupButton
        type="button"
        variant="ghost"
        size="icon-xs"
        data-composer-menu-trigger="true"
        data-composer-attach="true"
        aria-haspopup="menu"
        aria-expanded={attachmentAvailable && open}
        disabled={!attachmentAvailable}
        aria-label={translate("chat.addAttachment")}
        title={translate("chat.attachFilesTooltip")}
        onClick={onToggle}
        className={`${iconButtonClassName} h-9 w-9 rounded-full sm:h-8 sm:w-8`}
      >
        {rich ? <Paperclip data-icon="attach" aria-hidden="true" className="h-4 w-4" strokeWidth={2} /> : <PlusIcon />}
      </InputGroupButton>

      {attachmentAvailable && open && (
        <ComposerMenuSurface
          align="start"
          className={`${menuClassName} w-32 rounded-2xl border bg-stone-900/72 shadow-2xl shadow-stone-950/20`}
        >
          <div className="p-2">
            {canPickPhoto ? <button
              type="button"
              onClick={onPickPhoto}
              className={`${menuItemClassName} block w-full rounded-xl px-3 py-2 text-left text-sm transition`}
            >
              {rich ? <ImageIcon data-icon="photo" aria-hidden="true" className="composer-attach-icon" /> : null}
              {translate("chat.photo")}</button> : null}
            {canPickFile ? <button
              type="button"
              onClick={onPickFile}
              className={`${menuItemClassName} mt-1 block w-full rounded-xl px-3 py-2 text-left text-sm transition`}
            >
              {rich ? <FileText data-icon="file" aria-hidden="true" className="composer-attach-icon" /> : null}
              {translate("chat.file")}</button> : null}
          </div>
        </ComposerMenuSurface>
      )}
    </div>
  );
}
