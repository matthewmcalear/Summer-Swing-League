import { NextResponse } from "next/server";

export function GET(request: Request) {
  const url = new URL("/westmount-analysis.html", request.url);
  return NextResponse.redirect(url, 302);
}
