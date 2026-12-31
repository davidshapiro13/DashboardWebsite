export type ReelPlatform={platform:string;status:string;url:string|null;error:string|null};
export type ReelEntry={id:string;nativeSchedule:boolean;file:string;caption:string;hashtags:string;scheduledAt:string;status:string;platforms:ReelPlatform[];instagramCaption:string;tiktokCaption:string;youtubeTitle:string;youtubeDescription:string;youtubePrivacy:string};
export function parseCsv(text:string):{header:string[];rows:Record<string,string>[]};
export function csvLine(header:string[],row:Record<string,string>):string;
export function rowId(row:Record<string,string>):string;
export function toReelEntries(rows:Record<string,string>[],state:unknown):ReelEntry[];
