import os

from playwright.sync_api import expect

BASE_URL = os.getenv("FRONTEND_URL")

# The phone width named in the acceptance criteria of #786.
MOBILE_VIEWPORT = {"width": 360, "height": 800}


def test_lp_incomplete_submit_shows_first_problem_on_mobile(logged_in_page, step):
    """
    Regression #786: an incomplete Lesson Plan submit at 360px must bring the first
    problem into view and focus, with its error message linked for screen readers.
    The teacher's single board/medium/class may be filled in automatically, so the
    test does not assume which field comes first; it checks the focused one.
    """
    page = logged_in_page
    page.set_viewport_size(MOBILE_VIEWPORT)

    with step("Open the Lesson Plan form"):
        page.goto(f"{BASE_URL}/#/content-generation/lesson-plan")
        page.wait_for_load_state("networkidle")

    submit = page.locator("form button[type='submit']")
    with step("Submit the form with the chapter and sub-topic still empty"):
        expect(submit).to_be_enabled()
        submit.click()

    with step("Focus moved to an invalid field that is in view"):
        focused = page.locator("ng-select input:focus")
        expect(focused).to_have_count(1)
        expect(focused).to_be_in_viewport()
        expect(focused).to_have_attribute("aria-invalid", "true")

    with step("The field's error message is shown and linked to it"):
        error_id = focused.get_attribute("aria-describedby")
        assert error_id, "focused field has no aria-describedby"
        error = page.locator(f"#{error_id}")
        expect(error).to_be_visible()
        expect(error).to_contain_text("is required")


def test_drawer_close_button_on_mobile(logged_in_page, step):
    """Regression #786: the drawer close control is a named button that works from the keyboard."""
    page = logged_in_page
    page.set_viewport_size(MOBILE_VIEWPORT)

    with step("Open the navigation drawer"):
        page.goto(f"{BASE_URL}/#/content-generation")
        page.wait_for_load_state("networkidle")
        page.get_by_role("button", name="Open navigation menu").click()

    close = page.get_by_role("button", name="Close navigation menu")
    with step("Close it with the keyboard"):
        expect(close).to_be_visible()
        close.focus()
        page.keyboard.press("Enter")

    with step("The drawer is closed"):
        expect(page.locator("nav.sidebar.hide")).to_have_count(1)
