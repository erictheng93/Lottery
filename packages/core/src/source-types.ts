export interface TrendHistoryItem {
  issue: string;
  code: string;
  codeStyle: string | null;
  saleStartTime: string | null;
}

export interface TrendHistoryResponse {
  code: number;
  msg: string;
  sign?: string | null;
  data: TrendHistoryItem[] | null;
}
