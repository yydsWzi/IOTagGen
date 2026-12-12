import React, { ChangeEvent, RefObject, useState } from 'react';
import { Upload } from 'lucide-react';

interface ImportFileButtonProps {
  inputRef?: RefObject<HTMLInputElement | null>;
  accept: string;
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  disabled?: boolean;
  buttonText?: string;
}

export const ImportFileButton: React.FC<ImportFileButtonProps> = ({
  inputRef,
  accept,
  onChange,
  disabled = false,
  buttonText = '选择文件',
}) => {
  const [fileName, setFileName] = useState('');
  const ownInputRef = React.useRef<HTMLInputElement>(null);
  const targetRef = inputRef ?? ownInputRef;

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    setFileName(event.currentTarget.files?.[0]?.name ?? '');
    onChange?.(event);
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <input ref={targetRef} type="file" accept={accept} disabled={disabled} onChange={handleChange} className="hidden" />
      <button
        type="button"
        onClick={() => targetRef.current?.click()}
        disabled={disabled}
        className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded border border-gray-600 bg-gray-700 px-3 py-2 text-sm text-white hover:bg-gray-600 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Upload size={15} />{buttonText}
      </button>
      {fileName && <span className="min-w-0 truncate text-xs text-gray-400" title={fileName}>{fileName}</span>}
    </div>
  );
};
