const Crypto = require("crypto");

const DeveloperName = "FRUX";
const ApiVersion = "2.0.0";
const AllowedValuePattern = /^[a-z0-9][a-z0-9.\-]{0,63}$/;
const MaximumPromptLength = 4000;
const MaximumContextLength = 1000;
const EngineTimeoutMilliseconds = 55000;
const DefaultModel = "claude";
const DefaultMode = "general";
const DefaultStyle = "system";

const ModelCatalog = [
  "general",
  "chatgpt",
  "chatgpt-fast",
  "chatgpt-6-3-astra",
  "claude",
  "gemini",
  "github-copilot",
  "microsoft-copilot",
];

const ModeCatalog = [
  "general",
  "creative",
  "coding",
  "research",
  "analysis",
  "brainstorming",
  "image",
  "summarization",
  "writing",
];

const StyleCatalog = ["system", "conversational"];

class FruxError extends Error {
  constructor(StatusCode, Message) {
    super(Message);
    this.StatusCode = StatusCode;
  }
}

function ApplyCommonHeaders(Response) {
  Response.setHeader("Access-Control-Allow-Origin", "*");
  Response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  Response.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Frux-Key");
  Response.setHeader("Cache-Control", "no-store");
  Response.setHeader("X-Frux-Api", ApiVersion);
}

function SendJson(Response, StatusCode, Body) {
  Response.status(StatusCode).json(Body);
}

function SendFailure(Response, Failure) {
  let KnownFailure = Failure;
  if (!(Failure instanceof FruxError)) {
    const FailureName = Failure && Failure.name ? Failure.name : "UnknownFailure";
    console.error("FRUX unexpected failure type:", FailureName);
    const IsTimeout = FailureName === "TimeoutError" || FailureName === "AbortError";
    KnownFailure = IsTimeout
      ? new FruxError(504, "FRUX engine took too long to answer, try again")
      : new FruxError(502, "FRUX engine failed while handling the request");
  }
  console.error("FRUX request failed with status", KnownFailure.StatusCode, "-", KnownFailure.message);
  if (Response.headersSent) {
    Response.write("\n[FRUX stream interrupted]\n");
    Response.end();
    return;
  }
  SendJson(Response, KnownFailure.StatusCode, {
    Developer: DeveloperName,
    Status: false,
    Message: KnownFailure.message,
  });
}

function ReadSingleValue(RawValue) {
  const SelectedValue = Array.isArray(RawValue) ? RawValue[0] : RawValue;
  if (typeof SelectedValue === "string") return SelectedValue.trim();
  if (typeof SelectedValue === "number") return String(SelectedValue);
  return "";
}

function ReadInput(Request) {
  const UsesBody = Request.method === "POST" && Request.body && typeof Request.body === "object";
  const Source = UsesBody ? Request.body : Request.query || {};
  return {
    Prompt: ReadSingleValue(Source.prompt),
    Context: ReadSingleValue(Source.context),
    Model: ReadSingleValue(Source.model),
    Mode: ReadSingleValue(Source.mode),
    Style: ReadSingleValue(Source.style),
    Format: ReadSingleValue(Source.format).toLowerCase(),
  };
}

function ValidateInput(Input) {
  if (!Input.Prompt) {
    throw new FruxError(400, "Prompt is required. Example: ?prompt=your text here");
  }
  if (Input.Prompt.length > MaximumPromptLength) {
    throw new FruxError(400, "Prompt is too long. Maximum is " + MaximumPromptLength + " characters");
  }
  if (Input.Context.length > MaximumContextLength) {
    throw new FruxError(400, "Context is too long. Maximum is " + MaximumContextLength + " characters");
  }
  const CheckedModel = Input.Model || DefaultModel;
  const CheckedMode = Input.Mode || DefaultMode;
  const CheckedStyle = Input.Style || DefaultStyle;
  const ValueChecks = [
    ["model", CheckedModel],
    ["mode", CheckedMode],
    ["style", CheckedStyle],
  ];
  for (const [FieldName, FieldValue] of ValueChecks) {
    if (!AllowedValuePattern.test(FieldValue)) {
      throw new FruxError(400, "Invalid " + FieldName + " value. Use lowercase letters, digits, dots and dashes only");
    }
  }
  return {
    Prompt: Input.Prompt,
    Context: Input.Context,
    Model: CheckedModel,
    Mode: CheckedMode,
    Style: CheckedStyle,
    Format: Input.Format === "text" ? "text" : "json",
  };
}

function HasValidAccessKey(Request) {
  const RequiredKey = process.env.FRUX_API_KEY;
  if (!RequiredKey) return true;
  const QueryKey = Request.query ? ReadSingleValue(Request.query.key) : "";
  const ProvidedKey = ReadSingleValue(Request.headers["x-frux-key"]) || QueryKey;
  const RequiredBuffer = Buffer.from(RequiredKey);
  const ProvidedBuffer = Buffer.from(ProvidedKey);
  if (RequiredBuffer.length !== ProvidedBuffer.length) return false;
  return Crypto.timingSafeEqual(RequiredBuffer, ProvidedBuffer);
}

function ExtractReplyText(EventData) {
  if (!EventData || EventData === "{}") return "";
  let ParsedData;
  try {
    ParsedData = JSON.parse(EventData);
  } catch (ParseFailure) {
    return EventData;
  }
  if (typeof ParsedData === "string") return ParsedData;
  if (ParsedData && typeof ParsedData === "object") {
    for (const FieldName of ["content", "text", "delta", "token", "chunk"]) {
      if (typeof ParsedData[FieldName] === "string" && ParsedData[FieldName]) {
        return ParsedData[FieldName];
      }
    }
  }
  return "";
}

async function ReadEventStream(StreamBody, OnEvent) {
  const Reader = StreamBody.getReader();
  const Decoder = new TextDecoder("utf-8");
  let PendingText = "";
  let EventName = null;
  let DataLines = [];

  const DispatchEvent = () => {
    if (!EventName && DataLines.length === 0) return false;
    const ShouldStop = OnEvent(EventName, DataLines.join("\n"));
    EventName = null;
    DataLines = [];
    return ShouldStop === true;
  };

  const HandleLine = (Line) => {
    if (Line === "") return DispatchEvent();
    if (Line.startsWith(":")) return false;
    if (Line.startsWith("event:")) {
      EventName = Line.slice(6).trim();
      return false;
    }
    if (Line.startsWith("data:")) {
      DataLines.push(Line.slice(5).replace(/^ /, ""));
      return false;
    }
    DataLines.push(Line);
    return false;
  };

  try {
    while (true) {
      const ReadResult = await Reader.read();
      if (ReadResult.done) break;
      PendingText += Decoder.decode(ReadResult.value, { stream: true });
      let LineEnd = PendingText.indexOf("\n");
      while (LineEnd !== -1) {
        const Line = PendingText.slice(0, LineEnd).replace(/\r$/, "");
        PendingText = PendingText.slice(LineEnd + 1);
        if (HandleLine(Line)) return;
        LineEnd = PendingText.indexOf("\n");
      }
    }
    PendingText += Decoder.decode();
    if (PendingText) HandleLine(PendingText.replace(/\r$/, ""));
    DispatchEvent();
  } finally {
    Reader.cancel().catch(() => {});
  }
}

async function RequestFruxEngine(Input, OnChunk) {
  const EngineUrl = process.env.FRUX_BACKEND_URL;
  if (!EngineUrl) {
    console.error("FRUX_BACKEND_URL is missing in the Vercel environment variables");
    throw new FruxError(500, "FRUX engine is not configured");
  }
  const EngineOrigin = new URL(EngineUrl).origin;
  const EnginePayload = {
    prompt: Input.Prompt,
    model: Input.Model,
    mode: Input.Mode,
    style: Input.Style,
  };
  if (Input.Context) EnginePayload.context = Input.Context;

  let EngineResponse;
  try {
    EngineResponse = await fetch(EngineUrl, {
      method: "POST",
      headers: {
        Accept: "text/event-stream",
        "Accept-Language": "en-US,en;q=0.9",
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:152.0) Gecko/20100101 Firefox/152.0",
        Origin: EngineOrigin,
        Referer: EngineOrigin + "/",
        "Sec-Fetch-Dest": "empty",
        "Sec-Fetch-Mode": "cors",
        "Sec-Fetch-Site": "same-origin",
      },
      body: JSON.stringify(EnginePayload),
      signal: AbortSignal.timeout(EngineTimeoutMilliseconds),
    });
  } catch (ConnectionFailure) {
    console.error("FRUX engine connection failed:", ConnectionFailure.name);
    if (ConnectionFailure.name === "TimeoutError") throw ConnectionFailure;
    throw new FruxError(502, "FRUX engine is unreachable, try again shortly");
  }

  if (!EngineResponse.ok) {
    console.error("FRUX engine answered with status", EngineResponse.status);
    if (EngineResponse.body) EngineResponse.body.cancel().catch(() => {});
    if (EngineResponse.status === 429) {
      throw new FruxError(429, "FRUX engine is rate limited, retry in a minute");
    }
    if (EngineResponse.status === 400 || EngineResponse.status === 422) {
      throw new FruxError(400, "FRUX engine rejected the model, mode or style value");
    }
    throw new FruxError(502, "FRUX engine is unavailable, try again shortly");
  }

  let ReceivedChunkCount = 0;
  let EngineReportedFailure = false;

  await ReadEventStream(EngineResponse.body, (EventName, EventData) => {
    if (EventName === "done" || EventData === "[DONE]") return true;
    if (EventName === "meta") return false;
    if (EventName === "error") {
      EngineReportedFailure = true;
      return true;
    }
    const ReplyText = ExtractReplyText(EventData);
    if (ReplyText) {
      ReceivedChunkCount += 1;
      OnChunk(ReplyText);
    }
    return false;
  });

  if (EngineReportedFailure) {
    throw new FruxError(502, "FRUX engine failed while writing the reply");
  }
  if (ReceivedChunkCount === 0) {
    throw new FruxError(502, "FRUX engine returned an empty reply");
  }
}

module.exports = {
  DeveloperName,
  ApiVersion,
  DefaultModel,
  DefaultMode,
  DefaultStyle,
  ModelCatalog,
  ModeCatalog,
  StyleCatalog,
  MaximumPromptLength,
  FruxError,
  ApplyCommonHeaders,
  SendJson,
  SendFailure,
  ReadInput,
  ValidateInput,
  HasValidAccessKey,
  RequestFruxEngine,
  ExtractReplyText,
  ReadEventStream,
};
