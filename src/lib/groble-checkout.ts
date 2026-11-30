import type { CheckoutState } from '../../packages/payment-chat/src/checkout-flow';

export function beginGrobleCheckout(options: {
  enabled: boolean; state: CheckoutState; userId: string;
  save: (userId: string, orderId: string) => { kind: string };
  navigate: (url: string) => void;
}): string {
  if (!options.enabled) return '결제 연결을 준비하고 있어요.';
  if (options.state.kind !== 'payment_required') return '최신 주문 상태를 다시 확인해주세요.';
  try {
    const url = new URL(options.state.checkoutUrl);
    if (url.protocol !== 'https:' || !['groble.im', 'www.groble.im'].includes(url.hostname)
      || url.username || url.password || url.port || url.hash || !/^\/payment\/[^/]+\/?$/.test(url.pathname))
      return '결제창 주소를 확인하지 못했어요.';
    if (options.save(options.userId, options.state.orderId).kind !== 'saved')
      return '주문을 보관하지 못했어요. 브라우저 저장소를 허용한 뒤 다시 시도해주세요.';
    options.navigate(url.href);
    return '';
  } catch { return '결제창을 열지 못했어요. 다시 시도해주세요.'; }
}
