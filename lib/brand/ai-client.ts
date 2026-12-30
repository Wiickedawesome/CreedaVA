export interface CreativeAIRequest {
  model: string;
  contents: unknown;
  config?: {
    temperature?: number;
    responseMimeType?: string;
  };
}

export interface CreativeAIResponse {
  text?: string;
}

export interface CreativeAIClient {
  models: {
    generateContent(request: CreativeAIRequest): Promise<CreativeAIResponse>;
  };
}
