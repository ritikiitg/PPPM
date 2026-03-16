import { useState, useRef, useCallback } from 'react';
import { useSound } from '../../context/SoundContext';
import styles from './MediaUpload.module.css';

interface MediaFile {
  id: string;
  file: File;
  preview: string;
  type: 'image' | 'video' | 'audio';
}

interface MediaUploadProps {
  files: MediaFile[];
  onFilesChange: (files: MediaFile[]) => void;
  maxFiles?: number;
  disabled?: boolean;
}

const ACCEPTED_TYPES: Record<string, 'image' | 'video' | 'audio'> = {
  'image/jpeg': 'image', 'image/png': 'image', 'image/webp': 'image', 'image/gif': 'image',
  'video/mp4': 'video', 'video/webm': 'video', 'video/quicktime': 'video',
  'audio/mpeg': 'audio', 'audio/wav': 'audio', 'audio/webm': 'audio', 'audio/ogg': 'audio',
};

export default function MediaUpload({ files, onFilesChange, maxFiles = 10, disabled }: MediaUploadProps) {
  const { playSound } = useSound();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const processFiles = useCallback((fileList: FileList | File[]) => {
    const newFiles: MediaFile[] = [];
    for (const file of Array.from(fileList)) {
      if (files.length + newFiles.length >= maxFiles) break;
      const type = ACCEPTED_TYPES[file.type];
      if (!type) continue;

      newFiles.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        preview: URL.createObjectURL(file),
        type,
      });
    }
    if (newFiles.length > 0) {
      onFilesChange([...files, ...newFiles]);
      playSound('click');
    }
  }, [files, maxFiles, onFilesChange, playSound]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (!disabled) processFiles(e.dataTransfer.files);
  }, [disabled, processFiles]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!disabled) setIsDragging(true);
  };

  const handleRemove = (id: string) => {
    playSound('click');
    const file = files.find(f => f.id === id);
    if (file) URL.revokeObjectURL(file.preview);
    onFilesChange(files.filter(f => f.id !== id));
  };

  const openCamera = async () => {
    playSound('button');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      // Create a video element to capture a photo
      const video = document.createElement('video');
      video.srcObject = stream;
      await video.play();

      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(video, 0, 0);
      stream.getTracks().forEach(t => t.stop());

      canvas.toBlob((blob) => {
        if (blob) {
          const file = new File([blob], `camera_${Date.now()}.jpg`, { type: 'image/jpeg' });
          processFiles([file]);
        }
      }, 'image/jpeg', 0.9);
    } catch {
      // Camera not available
    }
  };

  return (
    <div className={styles.container}>
      {/* Drop Zone */}
      <div
        className={`${styles.dropZone} ${isDragging ? styles.dropZoneActive : ''} ${disabled ? styles.dropZoneDisabled : ''}`}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={() => setIsDragging(false)}
        onClick={() => !disabled && fileInputRef.current?.click()}
      >
        <div className={styles.dropIcon}>{isDragging ? '💫' : '📎'}</div>
        <p className={styles.dropText}>
          {isDragging ? 'Drop files here!' : 'Drag & drop photos, videos, or audio'}
        </p>
        <div className={styles.dropActions}>
          <button className="btn btn-secondary btn-sm" onClick={(e) => { e.stopPropagation(); openCamera(); }} disabled={disabled}>
            📸 Camera
          </button>
          <button className="btn btn-secondary btn-sm" onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }} disabled={disabled}>
            📁 Browse
          </button>
        </div>
        <p className={styles.dropHint}>{files.length}/{maxFiles} files</p>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*,audio/*"
        multiple
        className={styles.hiddenInput}
        onChange={(e) => e.target.files && processFiles(e.target.files)}
      />

      {/* File Preview Grid */}
      {files.length > 0 && (
        <div className={styles.previewGrid}>
          {files.map((f) => (
            <div key={f.id} className={styles.previewItem}>
              {f.type === 'image' ? (
                <img src={f.preview} alt="" className={styles.previewImg} />
              ) : f.type === 'video' ? (
                <video src={f.preview} className={styles.previewImg} />
              ) : (
                <div className={styles.audioPreview}>🎵</div>
              )}
              <button className={styles.removeBtn} onClick={() => handleRemove(f.id)} aria-label="Remove">✕</button>
              <span className={styles.fileType}>{f.type}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
