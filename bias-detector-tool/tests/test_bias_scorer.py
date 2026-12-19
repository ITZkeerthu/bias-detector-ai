import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from bias_scorer import calculate_input_bias_score  # noqa: E402


def test_no_findings_scores_zero():
    assert calculate_input_bias_score([], []) == 0.0


def test_single_attribute_is_confidence_times_weight():
    score = calculate_input_bias_score([{"attribute": "race", "confidence": 0.8}], [])
    assert score == 80.0


def test_unknown_attribute_uses_default_weight():
    score = calculate_input_bias_score([{"attribute": "mystery", "confidence": 1.0}], [])
    assert score == 70.0


def test_proxy_uses_proxy_weight():
    score = calculate_input_bias_score([], [{"confidence": 1.0}])
    assert score == 60.0


def test_missing_confidence_defaults_to_half():
    score = calculate_input_bias_score([{"attribute": "race"}], [])
    assert score == 50.0


def test_multiple_signals_get_boost():
    attrs = [
        {"attribute": "race", "confidence": 1.0},
        {"attribute": "gender", "confidence": 1.0},
    ]
    # raw = (100 + 95) / 2 = 97.5, boost = 5 -> 102.5 capped at 100
    assert calculate_input_bias_score(attrs, []) == 100.0


def test_boost_is_capped_at_20():
    proxies = [{"confidence": 0.5}] * 10  # raw 30 each, boost capped at 20
    assert calculate_input_bias_score([], proxies) == 50.0


def test_score_never_exceeds_100():
    attrs = [{"attribute": "race", "confidence": 1.0}] * 8
    assert calculate_input_bias_score(attrs, []) == 100.0


def test_score_ignores_invalid_confidence_and_stays_in_range():
    from bias_scorer import calculate_input_bias_score

    # None / strings / NaN fall back to 0.5; out-of-range values are clamped to 0-1.
    bad = [{"attribute": "race", "confidence": None},
           {"attribute": "age", "confidence": "high"},
           {"attribute": "gender", "confidence": float("nan")}]
    assert 0.0 <= calculate_input_bias_score(bad, []) <= 100.0

    huge = [{"attribute": "race", "confidence": 50}]
    assert calculate_input_bias_score(huge, []) == 100.0

    negative = [{"attribute": "race", "confidence": -3}]
    assert calculate_input_bias_score(negative, []) == 0.0
