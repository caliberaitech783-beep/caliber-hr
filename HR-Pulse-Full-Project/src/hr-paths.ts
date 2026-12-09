export const inPulseII = window.location.pathname.startsWith('/hr/');
export const hrAsset = (path: string) => (inPulseII ? '/hr/' : '/') + path;
// VITE_HR_API_ORIGIN is set only by a build for another host (render.yaml); the Azure build leaves it unset.
export const hrApiOrigin = inPulseII ? '/hr' : (import.meta.env.VITE_HR_API_ORIGIN || 'https://hr-api-cmll-783.azurewebsites.net');
export const hrSessionEndpoint = inPulseII ? '/hr/session/' : 'https://pulse.cmll.in/api/integrations/hr/';
