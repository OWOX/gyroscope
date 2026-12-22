/** The page of a Data Mart in OWOX that the canvas and the Funnel cards open. */
export const martPage = (projectId: string, martId: string) => `/ui/${projectId}/data-marts/${martId}/overview`;
/** Its data quality page. */
export const martQualityPage = (projectId: string, martId: string) => `/ui/${projectId}/data-marts/${martId}/quality`;
