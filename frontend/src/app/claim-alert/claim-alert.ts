import { Component, ElementRef, effect, input, output, viewChild } from '@angular/core';

@Component({
  selector: 'app-claim-alert',
  template: `
    @if (message()) {
      <div class="app-dialog-backdrop" (click)="cancelled.emit()">
        <div
          class="app-dialog-card claim-confirm"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="claim-confirm-title"
          aria-describedby="claim-confirm-message"
          (click)="$event.stopPropagation()"
        >
          <button
            type="button"
            class="app-dialog-close"
            (click)="cancelled.emit()"
            aria-label="ปิดหน้าต่าง"
          >✕</button>
          <span class="app-dialog-icon" aria-hidden="true">!</span>
          <h2 id="claim-confirm-title">ตรวจสอบก่อนยืนยันการแลก</h2>
          @if (rewardTitle()) {
            <p class="app-dialog-reward">{{ rewardTitle() }}</p>
          }
          <p class="app-dialog-copy" id="claim-confirm-message">{{ text() }}</p>
          <div class="app-dialog-actions">
            <button
              #confirmBtn
              type="button"
              class="app-dialog-btn app-dialog-btn-primary"
              (click)="confirmed.emit()"
            >
              ยืนยันการแลก
            </button>
            <button type="button" class="app-dialog-btn" (click)="cancelled.emit()">ยกเลิก</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .claim-confirm .app-dialog-copy { text-align: left; white-space: pre-line; }
  `,
})
export class ClaimAlert {
  readonly message = input('');
  readonly rewardTitle = input('');
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();

  private readonly confirmBtn = viewChild<ElementRef<HTMLButtonElement>>('confirmBtn');

  constructor() {
    effect(() => {
      if (!this.message() || typeof window === 'undefined') return;
      window.setTimeout(() => this.confirmBtn()?.nativeElement.focus(), 0);
    });
  }

  protected readonly text = () => this.message().trim();
}
