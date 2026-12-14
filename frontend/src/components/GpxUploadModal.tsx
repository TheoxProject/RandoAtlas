import { useState, type FormEvent } from 'react';
import { Upload, X } from 'lucide-react';
import { uploadGpxRoute } from '../api/client';
import type { AspectDirection, RouteDetail } from '../types/route';

interface GpxUploadModalProps {
  open: boolean;
  onClose: () => void;
  onUploaded: (route: RouteDetail) => void;
}

const ASPECTS: AspectDirection[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export function GpxUploadModal({ open, onClose, onUploaded }: GpxUploadModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [massif, setMassif] = useState('Chablais');
  const [skiRating, setSkiRating] = useState('2.3');
  const [exposure, setExposure] = useState('E1');
  const [orientations, setOrientations] = useState<AspectDirection[]>([]);
  const [accessNotes, setAccessNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const toggleAspect = (dir: AspectDirection) => {
    setOrientations((prev) =>
      prev.includes(dir) ? prev.filter((d) => d !== dir) : [...prev, dir],
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError('Please choose a .gpx file');
      return;
    }
    if (title.trim().length < 2) {
      setError('Please enter a route title');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('title', title.trim());
      if (massif.trim()) formData.append('massif', massif.trim());
      if (skiRating.trim()) formData.append('ski_rating', skiRating.trim());
      if (exposure.trim()) formData.append('exposure', exposure.trim());
      if (orientations.length > 0) formData.append('orientations', orientations.join(','));
      if (accessNotes.trim()) formData.append('access_notes', accessNotes.trim());

      const created = await uploadGpxRoute(formData);
      onUploaded(created);
      setFile(null);
      setTitle('');
      setAccessNotes('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload GPX');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-slate-950 p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-white">Upload GPX Ski Track</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-300">GPX File (max 5 MB)</label>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-sky-400/40 bg-slate-900/70 p-4 text-center transition hover:bg-slate-900">
              <Upload className="mb-1.5 h-5 w-5 text-sky-400" />
              <span className="font-medium text-slate-200">
                {file ? file.name : 'Click to select a .gpx file'}
              </span>
              <input
                type="file"
                accept=".gpx,application/gpx+xml,text/xml"
                onChange={(e) => {
                  const chosen = e.target.files?.[0] ?? null;
                  setFile(chosen);
                  if (chosen && !title) {
                    setTitle(chosen.name.replace(/\.gpx$/i, '').replace(/[_-]+/g, ' '));
                  }
                }}
                className="hidden"
              />
            </label>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-300">Route Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Pointe de Lachau from Abondance"
              className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block font-medium text-slate-300">Massif</label>
              <input
                type="text"
                value={massif}
                onChange={(e) => setMassif(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-2 text-slate-100 focus:border-sky-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-300">Ski Grade</label>
              <input
                type="text"
                value={skiRating}
                onChange={(e) => setSkiRating(e.target.value)}
                placeholder="2.3 or WS"
                className="w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-2 text-slate-100 focus:border-sky-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-300">Exposure</label>
              <select
                value={exposure}
                onChange={(e) => setExposure(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-slate-900 px-2 py-2 text-slate-100 focus:border-sky-400 focus:outline-none"
              >
                <option value="E1">E1</option>
                <option value="E2">E2</option>
                <option value="E3">E3</option>
                <option value="E4">E4</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-300">Main Aspects</label>
            <div className="flex flex-wrap gap-1">
              {ASPECTS.map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => toggleAspect(dir)}
                  className={`rounded px-2 py-1 font-mono-tabular text-[11px] font-semibold ${
                    orientations.includes(dir)
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {dir}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-300">Access / Trailhead Notes</label>
            <textarea
              rows={2}
              value={accessNotes}
              onChange={(e) => setAccessNotes(e.target.value)}
              placeholder="Parking, road closure, or snow line notes..."
              className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-200">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/10 bg-slate-900 px-4 py-2 font-semibold text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-sky-500 px-4 py-2 font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-60"
            >
              {submitting ? 'Uploading...' : 'Save Track'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
