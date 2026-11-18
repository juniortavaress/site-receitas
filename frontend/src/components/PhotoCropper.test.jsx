import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as crop from '../lib/crop';
import PhotoCropper from './PhotoCropper';

vi.mock('../lib/crop', async (importOriginal) => ({
  ...(await importOriginal()),
  loadImage: vi.fn(),
  cropToBlob: vi.fn(),
}));

const file = new File(['x'], 'p.jpg', { type: 'image/jpeg' });

beforeEach(() => {
  vi.clearAllMocks();
  crop.loadImage.mockResolvedValue({ naturalWidth: 2000, naturalHeight: 3000, src: 'blob:p' });
  crop.cropToBlob.mockResolvedValue(new Blob(['jpeg'], { type: 'image/jpeg' }));
});

describe('PhotoCropper', () => {
  it('opens as a dialog with a 4:3 frame and confirm is enabled once the photo loads', async () => {
    render(<PhotoCropper file={file} onCancel={() => {}} onConfirm={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'Ajustar a foto' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Usar esta foto' })).toBeEnabled());
  });

  it('confirms with the visible 4:3 region of the original photo', async () => {
    const onConfirm = vi.fn();
    render(<PhotoCropper file={file} onCancel={() => {}} onConfirm={onConfirm} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Usar esta foto', hidden: false }).then((b) => { expect(b).toBeEnabled(); return b; }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    const rect = crop.cropToBlob.mock.calls[0][1];
    expect(rect.sw / rect.sh).toBeCloseTo(4 / 3, 2); // always the card shape
    expect(rect.sw).toBeCloseTo(2000); // zoomed all the way out: full width of the photo
    expect(onConfirm.mock.calls[0][0]).toBeInstanceOf(Blob);
  });

  it('zooming in narrows the region that will be saved', async () => {
    render(<PhotoCropper file={file} onCancel={() => {}} onConfirm={() => {}} />);
    const slider = await screen.findByLabelText('Zoom');
    await waitFor(() => expect(slider).toBeEnabled());
    fireEvent.change(slider, { target: { value: '2' } });
    await userEvent.click(screen.getByRole('button', { name: 'Usar esta foto' }));
    await waitFor(() => expect(crop.cropToBlob).toHaveBeenCalled());
    expect(crop.cropToBlob.mock.calls[0][1].sw).toBeCloseTo(1000, -1);
  });

  it('arrow keys move the photo inside the frame', async () => {
    render(<PhotoCropper file={file} onCancel={() => {}} onConfirm={() => {}} />);
    const area = await screen.findByRole('group');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Usar esta foto' })).toBeEnabled());
    area.focus();
    for (let i = 0; i < 4; i += 1) fireEvent.keyDown(area, { key: 'ArrowDown' }); // look further down
    await userEvent.click(screen.getByRole('button', { name: 'Usar esta foto' }));
    await waitFor(() => expect(crop.cropToBlob).toHaveBeenCalled());
    const centred = (3000 - 2000 * 0.75) / 2; // sy when centred
    expect(crop.cropToBlob.mock.calls[0][1].sy).toBeGreaterThan(centred);
  });

  it('Esc and Cancelar close without saving', async () => {
    const onCancel = vi.fn();
    render(<PhotoCropper file={file} onCancel={onCancel} onConfirm={() => {}} />);
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(crop.cropToBlob).not.toHaveBeenCalled();
  });

  it('explains when the image cannot be opened', async () => {
    crop.loadImage.mockRejectedValue(new Error('invalid image'));
    render(<PhotoCropper file={file} onCancel={() => {}} onConfirm={() => {}} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível abrir essa imagem');
    expect(screen.getByRole('button', { name: 'Usar esta foto' })).toBeDisabled();
  });
});
