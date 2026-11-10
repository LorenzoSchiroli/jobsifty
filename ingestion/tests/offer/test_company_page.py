import pytest

from ingestion.offer.scraping.company_page import company_posting_url, is_company_page, linkedin_apply_url


@pytest.mark.parametrize("url, company", [
    ("https://careers.siemens.com/job/123", "Siemens AG"),
    ("https://www.zalando.de/jobs/ml-engineer", "Zalando SE"),
    ("https://jobs.lever.co/mistral/abc", "Mistral AI"),
    ("https://job-boards.greenhouse.io/deepl/jobs/42", "DeepL"),
    ("https://zendesk.wd1.myworkdayjobs.com/en-US/External/job/1", "Zendesk"),
    ("https://helsing.jobs.personio.de/job/9", "Helsing GmbH"),
    ("https://career5.successfactors.eu/career?company=bosch&career_job_req_id=1", "Bosch"),
])
def test_the_company_site_or_its_ats_listing_is_its_own_page(url, company):
    assert is_company_page(url, company)


@pytest.mark.parametrize("url, company", [
    ("https://uk.whatjobs.com/pub_api__cpl__1", "Siemens"),             # an aggregator
    ("https://www.hays.de/jobs/ml-engineer-siemens", "Siemens"),        # an agency naming the client
    ("https://jobs.lever.co/hays/abc", "Mistral AI"),                   # an agency's ATS board
    ("https://www.linkedin.com/jobs/view/1", "Acme"),
    ("javascript:alert(1)", "Acme"),
    ("", "Acme"),
    ("https://acme.com/jobs", ""),
])
def test_boards_agencies_and_junk_are_not(url, company):
    assert not is_company_page(url, company)


def test_the_first_company_page_wins_without_tracking():
    url = company_posting_url(
        "DeepL", "https://www.adzuna.de/details/1", "https://job-boards.greenhouse.io/deepl/jobs/42?utm_source=x&gh_src=y",
    )
    assert url == "https://job-boards.greenhouse.io/deepl/jobs/42?gh_src=y"
    assert company_posting_url("DeepL", None, "https://www.adzuna.de/details/1") is None


def test_linkedin_apply_link_is_read_from_the_hidden_code():
    page = ('<code id="applyUrl" style="display: none"><!--"https://www.linkedin.com/jobs/view/externalApply/7?'
            'url=https%3A%2F%2Fcareers%2Eacme%2Ecom%2Fjob%2F1%3Fa%3D1%26b%3D2&amp;urlHash=X"--></code>')
    assert linkedin_apply_url(page) == "https://careers.acme.com/job/1?a=1&b=2"
    assert linkedin_apply_url("<html>Easy Apply</html>") is None
    assert linkedin_apply_url(None) is None
