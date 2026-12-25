import { useRef, useState } from 'preact/hooks';
import { ApiError, createOrnamentJson, createPhotoOrnamentFormData } from '../core/api.js';
import { ORNAMENT_COLOR_META, ORNAMENT_TYPE_META } from '../core/constants.js';
import { processPhotoFile } from '../core/photo.js';
import {
  activeSheet,
  closeSheet,
  decorateMode,
  getMusic,
  getScene,
  handleSseOrnamentCreated,
  openSheet,
  placement,
  playHangSound,
  refreshOrnaments,
  refreshScenePreview,
  refreshVisitorMe,
  resetPhotoSelection,
  selColor,
  selPhotoBlob,
  selPhotoBytes,
  selPhotoPreviewUrl,
  selType,
  showToast,
  uiTick,
  visitorMe,
} from '../core/store.js';
import { Icon } from '../ui/Icons.js';
import { Sheet } from '../ui/Sheet.js';

export function DecorateSheet() {
  const sheet = activeSheet.value;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [photoBusy, setPhotoBusy] = useState(false);

  // Sign step local state
  const [anonymous, setAnonymous] = useState(true);
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (sheet !== 'decorate' && sheet !== 'sign') return null;

  const isPhoto = decorateMode.value === 'photo';
  const spot = placement.value;
  const tier = visitorMe.value?.maxTier ?? null;
  const photoPreview = selPhotoPreviewUrl.value;
  const photoSizeKb = Math.max(1, Math.round(selPhotoBytes.value / 1024));

  const switchMode = (next: 'ornament' | 'photo') => {
    decorateMode.value = next;
    uiTick(82, 0.09);
    refreshScenePreview();
  };

  const handleFileChange = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setPhotoBusy(true);
    try {
      const processed = await processPhotoFile(file);
      selPhotoPreviewUrl.value = processed.previewUrl;
      selPhotoBlob.value = processed.blob;
      selPhotoBytes.value = processed.bytes;
      refreshScenePreview();
      uiTick(86, 0.11);
    } catch {
      showToast('这张图片没法读取，换一张 JPG/PNG 试试');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleConfirmSpot = () => {
    if (!spot) return;
    if (isPhoto && !selPhotoBlob.value) {
      showToast('先选一张相片吧');
      return;
    }
    setFormError(null);
    openSheet('sign');
  };

  const handleSubmit = async () => {
    setFormError(null);
    if (!spot) {
      setFormError('先把装饰挂到树上吧。');
      return;
    }
    const trimmedName = name.trim();
    if (!anonymous && !trimmedName) {
      setFormError('实名的话，请填一下名字。');
      return;
    }
    if (isPhoto && !selPhotoBlob.value) {
      setFormError('请先选择一张相片。');
      return;
    }

    setSubmitting(true);
    try {
      const res =
        isPhoto && selPhotoBlob.value
          ? await createPhotoOrnamentFormData({
              color: selColor.value,
              theta: spot.theta,
              height: spot.height,
              radius: spot.radius,
              anonymous,
              ...(trimmedName ? { name: trimmedName } : {}),
              photoBlob: selPhotoBlob.value,
            })
          : await createOrnamentJson({
              type: selType.value,
              color: selColor.value,
              theta: spot.theta,
              height: spot.height,
              radius: spot.radius,
              anonymous,
              ...(trimmedName ? { name: trimmedName } : {}),
            });

      const scene = getScene();
      if (scene) {
        scene.clearPreview();
        scene.sparkleAt(res.ornament.theta, res.ornament.height, res.ornament.radius);
        scene.pulseLights();
      }
      handleSseOrnamentCreated(res.ornament, res.count);
      playHangSound();
      const music = getMusic();
      if (music?.ctx && !music.muted) music.chimeGliss(music.ctx.currentTime);

      if (isPhoto) {
        resetPhotoSelection();
        decorateMode.value = 'ornament';
        showToast('相框挂上啦！点它可看大图');
      } else {
        showToast('挂上啦！去信箱写句话吧');
      }
      setName('');
      setAnonymous(true);
      closeSheet();
      void refreshVisitorMe();
      void refreshOrnaments(false);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'quiz_required') {
        setFormError(err.message || '先答题才能装饰哦。');
        void refreshVisitorMe();
        setTimeout(() => openSheet('quiz'), 900);
        return;
      }
      setFormError(err instanceof Error ? err.message : '挂失败了，稍后再试。');
    } finally {
      setSubmitting(false);
    }
  };

  if (sheet === 'sign') {
    return (
      <Sheet
        id="signPanel"
        ariaLabel="署名"
        title="这个装饰是谁挂的？"
        titleIcon="medal"
        onClose={closeSheet}
      >
        <div class="toggle-row">
          <span class="toggle-label">署名</span>
          <div class="segmented" id="identitySeg" role="radiogroup" aria-label="署名方式">
            <button
              type="button"
              // biome-ignore lint/a11y/useSemanticElements: segmented control button intentionally uses role="radio" for touch layout
              role="radio"
              class={anonymous ? 'seg active' : 'seg'}
              aria-checked={anonymous}
              onClick={() => setAnonymous(true)}
            >
              匿名
            </button>
            <button
              type="button"
              // biome-ignore lint/a11y/useSemanticElements: segmented control button intentionally uses role="radio" for touch layout
              role="radio"
              class={!anonymous ? 'seg active' : 'seg'}
              aria-checked={!anonymous}
              onClick={() => setAnonymous(false)}
            >
              实名
            </button>
          </div>
        </div>

        {!anonymous ? (
          <label class="field" id="nameField">
            <span>你的名字</span>
            <input
              id="nameInput"
              type="text"
              maxLength={20}
              value={name}
              onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)}
              placeholder="填名字，挂饰卡上会显示"
            />
          </label>
        ) : null}

        <div class="sheet-actions">
          <button
            id="backPlaceBtn"
            class="btn btn-ghost"
            type="button"
            disabled={submitting}
            onClick={() => openSheet('decorate')}
          >
            返回调整位置
          </button>
          <button
            id="submitBtn"
            class="btn btn-primary"
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit()}
          >
            {submitting ? '正在挂上…' : '挂上圣诞树'}
          </button>
        </div>

        {formError ? (
          <p id="formError" class="form-error" role="alert">
            {formError}
          </p>
        ) : null}
      </Sheet>
    );
  }

  const readyToConfirm = Boolean(spot && (!isPhoto || photoPreview));

  return (
    <Sheet
      id="decoratePanel"
      ariaLabel="选择装饰"
      title="挂装饰"
      titleIcon="ball"
      headerExtra={
        <div
          class="segmented mode-seg"
          id="decorateModeSeg"
          role="radiogroup"
          aria-label="装饰模式"
        >
          <button
            type="button"
            // biome-ignore lint/a11y/useSemanticElements: segmented control button intentionally uses role="radio" for touch layout
            role="radio"
            class={!isPhoto ? 'seg active' : 'seg'}
            aria-checked={!isPhoto}
            onClick={() => switchMode('ornament')}
          >
            挂饰
          </button>
          <button
            type="button"
            // biome-ignore lint/a11y/useSemanticElements: segmented control button intentionally uses role="radio" for touch layout
            role="radio"
            class={isPhoto ? 'seg active' : 'seg'}
            aria-checked={isPhoto}
            onClick={() => switchMode('photo')}
          >
            相框
          </button>
        </div>
      }
      onClose={closeSheet}
    >
      {tier ? (
        <p id="tierLine" class="tier-line">
          <Icon name="medal" className="ic-inline" />
          <span class="tier-text">
            答对 {tier.score} 题 · 可挂{tier.label}
          </span>
          {tier.score < 10 ? (
            <button type="button" onClick={() => openSheet('quiz')}>
              重答冲更高
            </button>
          ) : null}
        </p>
      ) : null}

      {!isPhoto ? (
        <div id="ornamentTypes" class="chip-row" role="radiogroup" aria-label="装饰类型">
          {ORNAMENT_TYPE_META.map((item) => {
            const active = selType.value === item.key;
            return (
              <button
                key={item.key}
                type="button"
                class={active ? 'chip active' : 'chip'}
                aria-pressed={active}
                onClick={() => {
                  selType.value = item.key;
                  uiTick(79, 0.1);
                  refreshScenePreview();
                }}
              >
                <Icon name={item.key} />
                {item.label}
              </button>
            );
          })}
        </div>
      ) : (
        <div id="photoPickerBox" class="photo-picker">
          <div class="photo-preview-slot" id="photoPreviewSlot" aria-hidden={!photoPreview}>
            {photoPreview ? (
              <img id="photoPreviewImg" src={photoPreview} alt="相片预览" />
            ) : (
              <Icon name="photo" />
            )}
          </div>
          <div class="photo-picker-main">
            <button
              id="photoPickBtn"
              class="btn btn-ghost photo-pick-btn"
              type="button"
              disabled={photoBusy}
              onClick={() => {
                uiTick(80, 0.08);
                fileInputRef.current?.click();
              }}
            >
              <Icon name="photo" />
              <span>{photoPreview ? '换一张' : '选择相片'}</span>
            </button>
            <span id="photoMeta" class="photo-meta">
              {photoBusy
                ? '正在处理相片…'
                : photoPreview
                  ? `已就绪 · ${photoSizeKb} KB`
                  : '1:1 · 自动裁切压缩'}
            </span>
          </div>
          <input
            ref={fileInputRef}
            id="photoFileInput"
            type="file"
            accept="image/*"
            class="sr-only-input"
            aria-label="上传相片"
            onChange={(e) => void handleFileChange(e)}
          />
        </div>
      )}

      <div
        id="ornamentColors"
        class="chip-row"
        role="radiogroup"
        aria-label={isPhoto ? '相框颜色' : '装饰颜色'}
      >
        {ORNAMENT_COLOR_META.map((color) => {
          const active = selColor.value === color.key;
          return (
            <button
              key={color.key}
              type="button"
              class={active ? 'chip active' : 'chip'}
              aria-label={color.label}
              aria-pressed={active}
              onClick={() => {
                selColor.value = color.key;
                uiTick(84, 0.09);
                refreshScenePreview();
              }}
            >
              <span class={`swatch swatch-${color.key}`} />
              {color.label}
            </button>
          );
        })}
      </div>

      <p id="placeHint" class={readyToConfirm ? 'place-hint ready' : 'place-hint'}>
        {!spot
          ? '点树选择位置'
          : isPhoto && !photoPreview
            ? '先选一张相片，再挂到树上'
            : '已选好位置 · 点树可调整'}
      </p>

      <div class="sheet-actions">
        <button id="cancelPlaceBtn" class="btn btn-ghost" type="button" onClick={closeSheet}>
          取消
        </button>
        <button
          id="confirmPlaceBtn"
          class="btn btn-primary"
          type="button"
          disabled={!readyToConfirm}
          onClick={handleConfirmSpot}
        >
          就挂这里
        </button>
      </div>
    </Sheet>
  );
}
