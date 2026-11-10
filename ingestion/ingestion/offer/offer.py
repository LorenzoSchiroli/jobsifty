import logging
import time
from dataclasses import replace
from tqdm import tqdm

from ingestion.embedder import embed_chunks
from llmpool.llm import LLMPool
from ingestion.offer.models import EnrichedOffer
from ingestion.offer.parsing.parsing import parse_with_text
from ingestion.offer.parsing.sections import clean_description
from ingestion.offer.parsing.summary import summarize
from ingestion.offer.scraping.company_page import company_posting_url
from ingestion.offer.scraping.filters import _fetch_description_from_url
from ingestion.offer.scraping.models import JobOffer
from ingestion.offer.scraping.scopes import Scope
from ingestion.offer.scraping.scraping import scrape
from ingestion.offer.scraping.stored import StoredJobs
from ingestion.utils.text import truncate_description

logger = logging.getLogger(__name__)

def derive(offer: JobOffer, llm: LLMPool | None = None) -> EnrichedOffer:
    """Parse fields with rules and embed chunks; with `llm`, also a summary chunk
    (left out when the summary fails). The description is stored cleaned (`clean_description`),
    so BM25 and the job page read the same text the rules do. The employer's own page for the
    job is the board's apply link, else the job's URL itself (freehire lists ATS pages), when
    either belongs to the company."""
    offer = replace(offer, description=clean_description(offer.description))
    extraction, body = parse_with_text(offer)
    return EnrichedOffer(
        title=offer.title,
        company=offer.company,
        location=offer.location,
        url=offer.url,
        source=offer.source,
        posted_at=offer.posted_at,
        description=offer.description,
        chunks=embed_chunks(offer.title, body, summarize(offer, llm)),
        company_posting_url=company_posting_url(offer.company, offer.apply_url, offer.url),
        company_info=offer.company_info,
        **extraction.model_dump(),
    )


def _enrich_one(offer: JobOffer, llm: LLMPool | None = None) -> EnrichedOffer:
    if offer.url and not offer.description:
        logger.info("fetch  [%s] %s", offer.source, offer.title[:60])
        full_desc = _fetch_description_from_url(offer.url)
        if full_desc:
            offer.description = truncate_description(full_desc)

    if offer.description:
        offer.description = truncate_description(offer.description)

    logger.info("parse  [%s] %s", offer.source, offer.title[:60])
    return derive(offer, llm)


def enrich_all(
    scope: Scope, hours: int, sources=None, stored: StoredJobs = StoredJobs(), llm: LLMPool | None = None,
) -> list[EnrichedOffer]:
    t0 = time.monotonic()
    offers = scrape(scope, hours, sources, stored)
    if not offers:
        return []
    logger.info("Enriching %d offers...", len(offers))
    results = []
    for offer in tqdm(offers, desc="Enriching offers", unit="offer"):
        try:
            results.append(_enrich_one(offer, llm))
        except Exception as e:
            logger.warning("Failed to enrich offer: %s", e)
    elapsed = time.monotonic() - t0
    summarized = sum(any(c.get("summary") for c in r.chunks) for r in results)
    logger.info("Enrichment completed in %.1fs — %d offers enriched, %d with a summary (%s).",
                elapsed, len(results), summarized, llm.stats() if llm else "no LLM")
    return results
