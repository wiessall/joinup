"""Silent failure modes of the JSON source path: each would give a valid-looking file with wrong data.

Run: python3 -m pytest python/tests
"""
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import ird_normalize as ird  # noqa: E402


def _cfg(**kw) -> ird.CollectionConfig:
    return ird.CollectionConfig(collection_id="t", collection_label="T", **kw)


def _source(tmp_path: Path, records: list) -> Path:
    p = tmp_path / "src.json"
    p.write_text(json.dumps({"items": records}), encoding="utf-8")
    return p


def test_unwrap_keeps_the_records_own_id(tmp_path):
    # The version id changes with every new version; re-import matches on id.
    src = _source(tmp_path, [{"id": 1189, "v": {"id": 7588, "name": "x"}}])
    df = ird.load_source(src, _cfg(source={"records": "items", "unwrap": "v"}))
    assert df.loc[0, "id"] == "1189" and df.loc[0, "name"] == "x" and "v" not in df.columns


def test_language_object_follows_the_configured_order(tmp_path):
    src = _source(tmp_path, [{"pl": "fr", "t": {"fr": "Terrasses", "en": "Terraces"}},
                             {"pl": "fr", "t": {"fr": "Terrasses"}},
                             {"pl": "es", "t": {"ru": "Террасы"}}])
    df = ird.load_source(src, _cfg(source={"records": "items", "languages": ["en", "@pl"]}))
    assert list(df["t"]) == ["Terraces", "Terrasses", "Террасы"]


def test_mistyped_path_stops_the_run(tmp_path):
    # A path always gets a column, so a typo would otherwise just produce an empty facet.
    cfg = _cfg(source={"records": "items"},
               claims={"landuse.valeu": ird.FieldConfig(column="landuse.valeu")})
    df = ird.load_source(_source(tmp_path, [{"id": "1", "landuse": {"value": ["CROPLAND"]}}]), cfg)
    with pytest.raises(SystemExit):
        ird.Normalizer(cfg)._check_columns(df)


def test_failed_checks_leave_the_output_untouched(tmp_path):
    out = tmp_path / "out.json"
    out.write_text("previous good file", encoding="utf-8")
    cfg = _cfg(source={"records": "items"}, core={k: ird.FieldConfig(column=k) for k in ("id", "title", "description")},
               claims={"note": ird.FieldConfig(column="note", categorical=True)})
    src = _source(tmp_path, [{"id": "1", "title": "t", "description": "d", "note": "x" * 300}])
    with pytest.raises(SystemExit):   # a categorical value over 255 characters fails the content check
        ird.Normalizer(cfg, source=src).run(ird.load_source(src, cfg), out)
    assert out.read_text(encoding="utf-8") == "previous good file"


def test_redact_emails_removes_addresses_from_claims():
    mapper = ird.RecordMapper(_cfg(claims={"refs": ird.FieldConfig(column="refs", redact_emails=True)}))
    claims = mapper._map_raw_claims({"refs": ["Ask jo.bloggs@uni.example.org for data"]}, ["refs"])
    assert claims == {"refs": ["Ask [email removed] for data"]}


def test_pairs_keep_each_rating_with_its_aspect(tmp_path):
    # A rating attached to the wrong aspect would be a wrong facet value nobody notices.
    src = _source(tmp_path, [{"coping": {"drought": "WELL", "flood": None},
                              "impacts": {"soil_cover": {"value": 3}, "other": []},
                              "climate": {"seasonal_rainfall": [{"cope": "WELL", "season": "SUMMER"}]}}])
    cfg = _cfg(source={"records": "items"}, claims={
        "coping": ird.FieldConfig(column="coping", pairs="value"),
        "impacts": ird.FieldConfig(column="impacts", pairs="value"),
        "climate": ird.FieldConfig(column="climate", pairs="cope")})
    df = ird.load_source(src, cfg)
    assert df.loc[0, "coping"] == ["drought: WELL"]
    assert df.loc[0, "impacts"] == ["soil_cover: 3"]
    assert df.loc[0, "climate"] == ["seasonal_rainfall: WELL"]


def test_extract_email_takes_only_the_address():
    # Without extraction the whole text would become a contact's name.
    cfg = _cfg(core={"contacts": ird.FieldConfig(column="d", extract="email", keep_claim=True)})
    record = ird.RecordMapper(cfg)._map_core({"d": "<p>kindly contact: support@neerx.in<br>Visit us</p>"})
    assert record["contacts"] == [{"email": "support@neerx.in"}]


def _owner_cfg(mapping: dict) -> ird.CollectionConfig:
    cfg = _cfg(source={"records": "items"},
               core={k: ird.FieldConfig(column=k) for k in ("id", "title", "description")}
               | {"owner_name": ird.FieldConfig(column="org")},
               owner_names={"claim": "partner_organisations", "map": mapping},
               owners={"description": "org_description"}, owner_id_prefix="t")
    cfg.claims["partner_organisations"] = ird.FieldConfig(column="partner_organisations", categorical=True)
    cfg.claims["owner_name_source"] = ird.FieldConfig(column="owner_name_source", categorical=False)
    return cfg


def test_owner_map_entry_no_record_has_stops_the_run(tmp_path):
    # After a re-export with a renamed organisation the entry would silently stop applying.
    cfg = _owner_cfg({"Airtel / Viamo UGA": {"owner": "Airtel Uganda", "others": ["Viamo"]}})
    src = _source(tmp_path, [{"id": "1", "title": "t", "description": "d", "org": "Airtel / Viamo MWI"}])
    with pytest.raises(SystemExit):
        ird.Normalizer(cfg, source=src).run(ird.load_source(src, cfg), tmp_path / "out.json")


def test_owner_map_and_owners_file_agree(tmp_path):
    cfg = _owner_cfg({"Yara/IBM Partnership": {"owner": "Yara", "others": ["IBM"]}})
    src = _source(tmp_path, [
        {"id": "1", "title": "a", "description": "d", "org": "Yara/IBM Partnership", "org_description": "the partnership"},
        {"id": "2", "title": "b", "description": "d", "org": "Yara", "org_description": "<p>Yara grows knowledge</p>"},
        {"id": "3", "title": "c", "description": "d", "org": "Tata Consultancy Services (TCS)", "org_description": "<p></p>"}])
    out = tmp_path / "out.json"
    ird.Normalizer(cfg, source=src).run(ird.load_source(src, cfg), out)
    first = json.loads(out.read_text())["records"][0]
    assert first["core_fields"]["owner_id"] == "t_yara"
    assert first["claims"]["partner_organisations"]["value"] == ["IBM"]
    assert first["claims"]["owner_name_source"]["value"] == "Yara/IBM Partnership"
    owners = {o["id"]: o for o in json.loads((tmp_path / "out_owners.json").read_text())["records"]}
    # Yara's description comes from its own record, never from the partnership's.
    assert owners["t_yara"]["description"] == "<p>Yara grows knowledge</p>"
    assert owners["t_tata-consultancy-services-tcs"]["title"] == "Tata Consultancy Services"
    assert owners["t_tata-consultancy-services-tcs"]["field_acronym"] == "TCS"
    assert owners["t_tata-consultancy-services-tcs"]["description"] == ""


def test_owner_that_the_source_spells_differently_is_flagged(tmp_path, capsys):
    # "SNV" would become a second, empty owner next to the source's own SNV record.
    cfg = _owner_cfg({"NSO/SNV": {"owner": "SNV", "others": ["NSO"]}})
    src = _source(tmp_path, [{"id": "1", "title": "a", "description": "d", "org": "NSO/SNV"},
                             {"id": "2", "title": "b", "description": "d", "org": "SNV Netherlands Development Organisation"},
                             {"id": "3", "title": "c", "description": "d", "org": "SNVX Ltd"}])
    ird.Normalizer(cfg, source=src)._apply_owner_names(ird.load_source(src, cfg))
    out = capsys.readouterr().out
    assert "SNV Netherlands Development Organisation" in out and "SNVX" not in out
