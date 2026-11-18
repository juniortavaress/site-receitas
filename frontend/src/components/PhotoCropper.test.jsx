import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as crop from '../lib/crop';
import PhotoCropper from './PhotoCropper';

vi.mock('../lib/crop', async (importOriginal) => ({ ...(await importOriginal()), loadImage: vi.fn() }));

const IMG = { naturalWidth: 3000, naturalHeight: 1000, src: 'blob:photo' }; // a panorama
const file = new File(['x'], 'p.jpg', { type: 'image/jpeg' });

beforeEach(() => {
  vi.clearAllMocks();
  crop.loadImage.mockResolvedValue(IMG);
  // jsdom has no layout: give the photo area a size so pointer maths works (600 x 200 px)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
    const stage = this.classList?.contains('crop-stage');
    return { left: 0, top: 0, width: stage ? 600 : 640, height: stage ? 200 : 300, right: 600, bottom: 200, x: 0, y: 0 };
  });
});

async function open(props = {}) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(<PhotoCropper source={file} onCancel={onCancel} onConfirm={onConfirm} {...props} />);
  const ok = await screen.findByRole('button', { name: 'Usar este recorte' });
  await waitFor(() => expect(ok).toBeEnabled());
  return { onConfirm, onCancel, ok };
}

describe('PhotoCropper', () => {
  it('shows the whole photo with a box over it, a dot on each corner and a dash on each side', async () => {
    await open();
    expect(screen.getByRole('dialog', { name: 'Ajustar a foto' })).toBeInTheDocument();
    expect(document.querySelector('.crop-stage img')).toHaveAttribute('src', 'blob:photo');
    expect(document.querySelector('.crop-box')).toBeInTheDocument();
    expect([...document.querySelectorAll('.crop-handle')].map((h) => h.dataset.corner).sort())
      .toEqual(['e', 'n', 'ne', 'nw', 's', 'se', 'sw', 'w']);
  });

  it('starts with a centred 4:3 box that is inside the photo on all four sides', async () => {
    const { onConfirm, ok } = await open();
    await userEvent.click(ok);
    const [chosen, img] = onConfirm.mock.calls[0];
    expect(chosen.w).toBeCloseTo(0.3644, 3); // the panorama's biggest box (0.4444) at 82%
    expect(chosen.x).toBeCloseTo(0.3178, 3);
    expect(chosen.y).toBeCloseTo(0.09, 2); // room above and below too
    expect(img).toBe(IMG);
  });

  it('opens on a stored crop so it can be adjusted again', async () => {
    const { onConfirm, ok } = await open({ initial: { x: 0.5, y: 0, w: 0.4 } });
    await userEvent.click(ok);
    expect(onConfirm.mock.calls[0][0]).toEqual({ x: 0.5, y: 0, w: 0.4 });
  });

  it('arrow keys move the box and + / - resize it', async () => {
    const { onConfirm, ok } = await open({ initial: { x: 0.3, y: 0, w: 0.3 } });
    const stage = screen.getByRole('group');
    stage.focus();
    for (let i = 0; i < 3; i += 1) fireEvent.keyDown(stage, { key: 'ArrowRight' });
    fireEvent.keyDown(stage, { key: '-' });
    await userEvent.click(ok);
    const c = onConfirm.mock.calls[0][0];
    expect(c.w).toBeLessThan(0.3);
    expect(c.x + c.w / 2).toBeCloseTo(0.33 + 0.15, 2); // centre moved 3% right
  });

  it('has no slider or instructions: the box itself is the control', async () => {
    await open();
    expect(screen.queryByLabelText('Tamanho da área')).toBeNull();
    expect(screen.queryByText(/Arraste a área clara/)).toBeNull();
  });

  it('+ makes the box bigger', async () => {
    const { onConfirm, ok } = await open({ initial: { x: 0.3, y: 0, w: 0.2 } });
    const stage = screen.getByRole('group');
    fireEvent.keyDown(stage, { key: '+' });
    await userEvent.click(ok);
    expect(onConfirm.mock.calls[0][0].w).toBeGreaterThan(0.2);
  });

  it('dragging the box moves it', async () => {
    const { onConfirm, ok } = await open({ initial: { x: 0.2, y: 0, w: 0.3 } });
    const box = document.querySelector('.crop-box');
    const stage = document.querySelector('.crop-stage');
    fireEvent.pointerDown(box, { pointerId: 1, clientX: 200, clientY: 100 });
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 260, clientY: 100 }); // +60px of 600 = +10%
    fireEvent.pointerUp(stage, { pointerId: 1 });
    await userEvent.click(ok);
    expect(onConfirm.mock.calls[0][0].x).toBeCloseTo(0.3, 2);
  });

  it('dragging a corner resizes the box and keeps the opposite corner', async () => {
    const { onConfirm, ok } = await open({ initial: { x: 0.2, y: 0, w: 0.3 } });
    const handle = document.querySelector('.crop-handle.se');
    const stage = document.querySelector('.crop-stage');
    fireEvent.pointerDown(handle, { pointerId: 1, clientX: 300, clientY: 133 });
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 400, clientY: 190 });
    fireEvent.pointerUp(stage, { pointerId: 1 });
    await userEvent.click(ok);
    const c = onConfirm.mock.calls[0][0];
    expect(c.x).toBeCloseTo(0.2, 3); // north-west corner did not move
    expect(c.y).toBeCloseTo(0, 3);
    expect(c.w).toBeGreaterThan(0.3);
  });

  it('dragging a side resizes the box from that side', async () => {
    const { onConfirm, ok } = await open({ initial: { x: 0.2, y: 0.275, w: 0.2 } }); // vertically centred: room to grow
    const stage = document.querySelector('.crop-stage');
    fireEvent.pointerDown(document.querySelector('.crop-handle.e'), { pointerId: 1, clientX: 240, clientY: 60 });
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 360, clientY: 60 }); // right side to x = 0.6
    fireEvent.pointerUp(stage, { pointerId: 1 });
    await userEvent.click(ok);
    const c = onConfirm.mock.calls[0][0];
    expect(c.x).toBeCloseTo(0.2, 3); // left side did not move
    expect(c.w).toBeCloseTo(0.4, 2);
  });

  it('clicking on the photo outside the box jumps the box there', async () => {
    const { onConfirm, ok } = await open({ initial: { x: 0, y: 0, w: 0.2 } });
    fireEvent.pointerDown(document.querySelector('.crop-stage img'), { pointerId: 1, clientX: 480, clientY: 100 });
    fireEvent.pointerUp(document.querySelector('.crop-stage'), { pointerId: 1 });
    await userEvent.click(ok);
    const c = onConfirm.mock.calls[0][0];
    expect(c.x + c.w / 2).toBeCloseTo(0.8, 2);
  });

  it('Esc and Cancelar close without choosing anything', async () => {
    const { onCancel, onConfirm } = await open();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('explains when the image cannot be opened', async () => {
    crop.loadImage.mockRejectedValue(new Error('invalid image'));
    render(<PhotoCropper source={file} onCancel={() => {}} onConfirm={() => {}} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível abrir essa imagem');
    expect(screen.getByRole('button', { name: 'Usar este recorte' })).toBeDisabled();
  });
});
