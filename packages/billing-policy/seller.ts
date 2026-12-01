import seller from './seller-defaults.json' with { type: 'json' };

export const copyright = `© ${seller.COPYRIGHT_YEAR} ${seller.SELLER_LEGAL_NAME}`;
export const sellerLegalName = seller.SELLER_LEGAL_NAME;
export const operator = `Kofra is operated by ${seller.SELLER_LEGAL_NAME}`;
export const supportEmail = seller.SUPPORT_EMAIL;
export const supportPath = '/support';
